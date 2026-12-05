import type { Readable } from 'node:stream';
import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import {
    FALLBACK_TIME_ZONE,
    formatEmailFieldValue,
    relativeRangeFor,
    reportFileName,
    resolveTimeZone,
    zonedToday,
    type DashboardBundleRequest,
    type DesignFont,
    type TenantFormat,
    dashboardStyleOf,
    dashboardStyleOptionsOf,
    pageFontAsDesignFont,
    buildXlsxWorkbook,
    withDashboardDefaults,
    reportCompareText,
    reportPeriodText,
    reportWorkbookSheets,
} from '@imagina-base/shared';
import { and, eq } from 'drizzle-orm';
import type Redis from 'ioredis';
import { attachments } from '../db/schema';
import type { DashboardViewer } from '../dashboards/dashboards.service';
import { FilesService } from '../files/files.service';
import { REDIS } from '../redis/redis.module';
import { incrWithTtl } from '../redis/redis.util';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import { renderDashboardPdf } from './dashboard-pdf';
import { DashboardSnapshotService } from './dashboard-snapshot.service';
import { PublicDashboardsService } from './public-dashboards.service';

/** PDFs por enlace público cada 10 minutos (armar un PDF cuesta: sin sesión, con tope). */
export const PUBLIC_PDF_LIMIT = 30;

/** Un logo más pesado que esto no va al PDF (se deja sin logo). */
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** PNG o JPG por la firma del archivo (pdfmake sólo dibuja esos dos). */
export function imageKindOf(bytes: Buffer): 'png' | 'jpeg' | null {
    if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
    return null;
}

async function readUpTo(stream: Readable, max: number): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        size += b.length;
        if (size > max) {
            stream.destroy();
            return null;
        }
        chunks.push(b);
    }
    return Buffer.concat(chunks);
}

const CUSTOM_RE = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

/**
 * v0.1.480 (ADR-S116) — El período del PDF en palabras: «Del 01/11/2026 al
 * 30/11/2026 · vs período anterior», con las fechas en el formato de la
 * empresa. Sin período del tablero (cada gráfico con el suyo) o con uno
 * abierto («de hoy en adelante»), `null`: el PDF no lo dice.
 */
export function pdfPeriodText(body: DashboardBundleRequest, zone: string, format: TenantFormat, now: Date = new Date()): string | null {
    const preset = (body.period_preset ?? '').trim();
    if (preset === '') return null;
    const custom = CUSTOM_RE.exec(preset);
    const range = custom ? { from: custom[1]!, to: custom[2]! } : relativeRangeFor(preset, 'date', { now, timeZone: zone });
    if (!range || !range.from || !range.to) return null;
    const date = (v: string): string => formatEmailFieldValue({ type: 'date' }, v, { ...format, timezone: zone });
    const main = range.from === range.to ? `El ${date(range.from)}` : `Del ${date(range.from)} al ${date(range.to)}`;
    const compare = body.compare === 'previous' ? ' · vs período anterior' : body.compare === 'last_year' ? ' · vs año pasado' : '';
    return `${main}${compare}`;
}

/**
 * v0.1.480 (ADR-S116, fase 3) — El tablero como PDF para mostrarle a un
 * cliente: lo calcula con el acceso de `viewer` (el mismo motor y el mismo ACL
 * que la pantalla) y lo arma con el logo y el nombre de la marca, el período y
 * la hora de los datos. Lo usan «Descargar PDF» de la app y del enlace público.
 */
@Injectable()
export class DashboardPdfService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly snapshots: DashboardSnapshotService,
        private readonly publicDashboards: PublicDashboardsService,
        @Optional() private readonly files?: FilesService,
        @Optional() private readonly timeZones?: TenantTimeZones,
        @Optional() @Inject(REDIS) private readonly redis?: Redis,
    ) {}

    /**
     * El PDF del ENLACE PÚBLICO (sin sesión): con el acceso de quien publicó y
     * el período de la página si dejó cambiarlo. Con tope por enlace: 429 al
     * pasarlo, sin armar nada.
     */
    async renderPublic(token: string, period: string | undefined): Promise<{ buffer: Buffer; filename: string }> {
        const target = await this.publicDashboards.pdfTarget(token, period);
        if (this.redis) {
            const n = await incrWithTtl(this.redis, `pdash:pdf:${target.token}`, 600);
            if (n > PUBLIC_PDF_LIMIT) {
                throw new HttpException(
                    { code: 'public_pdf_limit', message: 'Se descargaron muchos PDF de este tablero. Prueba de nuevo en unos minutos.', data: { status: 429 } },
                    HttpStatus.TOO_MANY_REQUESTS,
                );
            }
        }
        return this.render(target.tenantId, target.dashboardId, target.viewer, target.period ? { period_preset: target.period } : {});
    }

    async render(
        tenantId: number,
        dashboardId: number,
        viewer: DashboardViewer,
        body: DashboardBundleRequest = {},
    ): Promise<{ buffer: Buffer; filename: string }> {
        const snap = await this.snapshots.snapshot(tenantId, dashboardId, viewer, body);
        const reports = this.snapshots.reports(snap);
        const blocks = this.snapshots.pdfBlocks(snap);
        const zone = resolveTimeZone(this.timeZones ? await this.timeZones.orUtc(tenantId) : FALLBACK_TIME_ZONE);
        const dateText = formatEmailFieldValue({ type: 'datetime' }, new Date().toISOString(), { ...snap.format, timezone: zone });
        const buffer = await renderDashboardPdf({
            title: snap.dashboard.name,
            description: snap.dashboard.description ?? null,
            companyName: snap.branding.app_name ?? snap.tenantName,
            logo: await this.logoDataUrl(tenantId, snap.branding.logo_file_id),
            // v0.1.493 — el período fijado en el tablero cuando el pedido no trae uno.
            periodText: pdfPeriodText(withDashboardDefaults(body, snap.dashboard.settings), zone, snap.format),
            dateText,
            reports,
            blocks,
            ...pdfStyleOf(snap.dashboard.settings, snap.branding.primary_color ?? null),
        });
        return { buffer, filename: `${reportFileName(snap.dashboard.name, zonedToday(zone))}.pdf` };
    }

    /**
     * v0.1.492 (ADR-S118) — «Descargar Excel» del tablero: una portada (nombre,
     * período, comparación y la hora de los datos) y una hoja por gráfico, con
     * números como números. Lo traía el informe; con los informes retirados lo
     * tiene el tablero. Mismo cálculo y ACL que el PDF.
     */
    async renderXlsx(
        tenantId: number,
        dashboardId: number,
        viewer: DashboardViewer,
        body: DashboardBundleRequest = {},
    ): Promise<{ buffer: Buffer; filename: string }> {
        const snap = await this.snapshots.snapshot(tenantId, dashboardId, viewer, body);
        const zone = resolveTimeZone(this.timeZones ? await this.timeZones.orUtc(tenantId) : FALLBACK_TIME_ZONE);
        const dateText = formatEmailFieldValue({ type: 'datetime' }, new Date().toISOString(), { ...snap.format, timezone: zone });
        const eff = withDashboardDefaults(body, snap.dashboard.settings);
        const bytes = buildXlsxWorkbook(
            reportWorkbookSheets({
                name: snap.dashboard.name,
                periodText: reportPeriodText(eff.period_preset ?? ''),
                compareText: reportCompareText(eff.compare ?? ''),
                dateText,
                entries: this.snapshots.reports(snap).map((r) => ({ title: r.title, subtitle: r.subtitle ?? undefined, report: r, error: null })),
            }),
        );
        return { buffer: Buffer.from(bytes), filename: `${reportFileName(snap.dashboard.name, zonedToday(zone))}.xlsx` };
    }

    /**
     * El logo de la marca (el que eligió la empresa, vale para cualquiera que
     * vea el informe) como `data:` URL. Cualquier problema = sin logo: un logo
     * roto nunca debe impedir el PDF.
     */
    async logoDataUrl(tenantId: number, fileId: number | null | undefined): Promise<string | null> {
        if (!this.files || !fileId) return null;
        try {
            const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .select({ key: attachments.storageKey, conn: attachments.storageConnectionId })
                    .from(attachments)
                    .where(and(eq(attachments.tenantId, tenantId), eq(attachments.id, fileId)))
                    .limit(1),
            );
            if (!row) return null;
            const bytes = await readUpTo(await this.files.readStream(tenantId, { storageKey: row.key, storageConnectionId: row.conn }), MAX_LOGO_BYTES);
            const kind = bytes ? imageKindOf(bytes) : null;
            return bytes && kind ? `data:image/${kind};base64,${bytes.toString('base64')}` : null;
        } catch {
            return null;
        }
    }
}

/**
 * v0.1.488 (ADR-S117) — El estilo del tablero y sus «Ajustes» para el PDF: el
 * color de los gráficos (el elegido o el de la marca), la letra de los
 * títulos y la del texto (la de «Página»). El fondo no: el PDF se imprime.
 */
export function pdfStyleOf(
    settings: unknown,
    brandAccent: string | null,
): { style: string; accent: string | null; titleFont: DesignFont | null; textFont: DesignFont | null } {
    const opts = dashboardStyleOptionsOf(settings);
    const page = settings !== null && typeof settings === 'object' ? (settings as { page?: { font?: unknown } }).page : undefined;
    return {
        style: dashboardStyleOf(settings),
        accent: opts.accent ?? brandAccent,
        titleFont: opts.titleFont,
        textFont: pageFontAsDesignFont(page?.font),
    };
}
