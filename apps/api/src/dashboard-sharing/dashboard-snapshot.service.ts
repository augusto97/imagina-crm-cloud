import { Injectable, NotFoundException } from '@nestjs/common';
import {
    brandingSchema,
    buildWidgetReport,
    CONTENT_WIDGET_TYPES,
    effectiveCapabilities,
    reportUserIds,
    tenantFormatSchema,
    type Branding,
    type Dashboard,
    type DashboardBundleRequest,
    type Field,
    type ReportContext,
    type ReportField,
    type Role,
    type TenantFormat,
    type WidgetReport,
    type WidgetSpec,
} from '@imagina-base/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { memberNames } from '../tenancy/member-names';
import { AggregateService } from '../aggregate/aggregate.service';
import { customRoles, lists, memberships, tenants, users } from '../db/schema';
import { DashboardsService, type DashboardViewer } from '../dashboards/dashboards.service';
import { FieldsService } from '../fields/fields.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { aclExtras } from '../lists/list-acl';
import type { DashboardPdfBlock } from './dashboard-pdf';

/**
 * v0.1.464 (J1) — Unos widgets calculados con el acceso de una persona, con
 * todo lo que hace falta para mostrarlos FUERA de la app (el tablero de un
 * enlace público o de un correo, y los bloques de un informe).
 */
export interface WidgetsSnapshot {
    /** `{ [widgetId]: data }`, igual que el bundle de la app. */
    data: Record<string, unknown>;
    /** Campos que USAN los widgets y que quien mira puede ver, por lista. */
    fields: Map<number, Field[]>;
    lists: Array<{ id: number; name: string; slug: string }>;
    /** Nombres de las personas que aparecen en los datos. */
    users: Map<number, string>;
    format: TenantFormat;
    tenantName: string;
    branding: Branding;
}

/** Lo que hace falta para mostrar un tablero FUERA de la app (sin sesión o por correo). */
export interface DashboardSnapshot extends WidgetsSnapshot {
    dashboard: Dashboard;
}

/** Claves de config de un widget que apuntan a un campo. */
const FIELD_KEY = /(^|_)field_id$/;
const FIELD_KEYS = /(^|_)field_ids$/;

/** Ids de campos que referencia la config de un widget (incluye los árboles de filtros). */
export function referencedFieldIds(value: unknown, out = new Set<number>()): Set<number> {
    if (Array.isArray(value)) {
        for (const v of value) referencedFieldIds(v, out);
        return out;
    }
    if (value === null || typeof value !== 'object') return out;
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
        if (FIELD_KEY.test(key) && typeof raw === 'number') {
            out.add(raw);
        } else if (FIELD_KEYS.test(key) && Array.isArray(raw)) {
            for (const v of raw) if (typeof v === 'number') out.add(v);
        } else {
            referencedFieldIds(raw, out);
        }
    }
    return out;
}

/**
 * v0.1.292 (ADR-S50) — Un tablero calculado con el acceso de UNA persona:
 * quien publicó el enlace público o quien es dueño del envío programado. Es
 * la única puerta de los datos que salen sin sesión: el motor, el ACL (scope
 * por rol y campos ocultos) y los widgets son los de la app.
 */
@Injectable()
export class DashboardSnapshotService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly dashboards: DashboardsService,
        private readonly fields: FieldsService,
        private readonly aggregate: AggregateService,
    ) {}

    /**
     * El acceso VIGENTE de una persona en la empresa (rol en vivo). `null` si
     * ya no es miembro, su cuenta está desactivada o sólo es cliente del portal:
     * en esos casos lo que publicó deja de mostrarse.
     */
    async viewerFor(tenantId: number, userId: number): Promise<DashboardViewer | null> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    role: memberships.role,
                    // C1 — el ACL por equipo de quien publicó.
                    teamIds: sql<string[] | null>`(SELECT array_agg(tm.team_id) FROM team_members tm WHERE tm.user_id = ${memberships.userId} AND tm.tenant_id = ${memberships.tenantId})`,
                    // C2 — su rol propio (fila en las listas y capacidades).
                    customRoleId: memberships.customRoleId,
                    customCaps: customRoles.capabilities,
                })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .leftJoin(customRoles, and(eq(customRoles.id, memberships.customRoleId), eq(customRoles.tenantId, memberships.tenantId)))
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId), isNull(users.disabledAt)))
                .limit(1),
        );
        // C3 — un invitado no publica ni envía tableros.
        if (!row || row.role === 'client' || row.role === 'guest') return null;
        const custom = row.customCaps ? (row.customCaps as string[]) : null;
        return {
            userId,
            role: row.role,
            teamIds: (row.teamIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
            customRoleId: custom ? row.customRoleId : null,
            capabilities: effectiveCapabilities(row.role as Role, custom),
        };
    }

    async snapshot(
        tenantId: number,
        dashboardId: number,
        viewer: DashboardViewer,
        body: DashboardBundleRequest = {},
    ): Promise<DashboardSnapshot> {
        // 404 si quien mira ya no puede ver el tablero (visibilidad, borrado).
        const dashboard = await this.dashboards.get(tenantId, dashboardId, viewer);
        const data = await this.dashboards.evaluateDashboard(tenantId, dashboard, viewer, body);
        return { dashboard, ...(await this.describe(tenantId, dashboard.widgets, data, viewer)) };
    }

    /** Lo que acompaña a los datos ya calculados: campos visibles, listas, personas, formato y marca. */
    async describe(tenantId: number, widgets: WidgetSpec[], data: Record<string, unknown>, viewer: DashboardViewer): Promise<WidgetsSnapshot> {
        const dataWidgets = widgets.filter((w) => !CONTENT_WIDGET_TYPES.includes(w.type) && w.list_id > 0);
        const listIds = [...new Set(dataWidgets.map((w) => w.list_id))];

        // Campos: sólo los que usan los widgets (no el esquema entero de la
        // lista) y nunca uno oculto para quien mira.
        const fieldsByList = new Map<number, Field[]>();
        const allById = new Map<number, Field>();
        for (const listId of listIds) {
            let hidden: Set<number>;
            try {
                const ctx = await this.aggregate.listContext(tenantId, String(listId), { ...aclExtras(viewer), userId: viewer.userId, role: viewer.role as Role });
                hidden = ctx.hidden;
            } catch {
                continue; // lista borrada o sin acceso: sus widgets ya traen su error
            }
            const wanted = new Set<number>();
            for (const w of dataWidgets.filter((x) => x.list_id === listId)) {
                referencedFieldIds(w.config, wanted);
                const d = data[w.id] as { columns?: Array<{ id?: number }> } | undefined;
                for (const c of d?.columns ?? []) if (typeof c.id === 'number') wanted.add(c.id);
            }
            const all = await this.fields.list(tenantId, String(listId)).catch(() => [] as Field[]);
            const visible = all.filter((f) => wanted.has(f.id) && !hidden.has(f.id));
            fieldsByList.set(listId, visible);
            for (const f of visible) allById.set(f.id, f);
        }

        const fieldOf = (id: unknown) => allById.get(Number(id));
        const userIds = new Set<number>();
        for (const w of dataWidgets) for (const id of reportUserIds(w, data[w.id], fieldOf)) userIds.add(id);

        const { listRows, tenantRow, userRows } = await this.tenantDb.withTenant(tenantId, async (tx) => ({
            listRows: listIds.length
                ? await tx.select({ id: lists.id, name: lists.name, slug: lists.slug }).from(lists).where(inArray(lists.id, listIds))
                : [],
            tenantRow: (await tx.select({ name: tenants.name, settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1))[0],
            // SEC — sólo personas de ESTA empresa (los ids salen de los datos).
            userRows: [...(await memberNames(tx, tenantId, [...userIds]))].map(([id, u]) => ({ id, name: u.name })),
        }));
        if (!tenantRow) throw new NotFoundException({ code: 'dashboard_not_found', data: { status: 404 } });
        const settings = (tenantRow.settings ?? {}) as Record<string, unknown>;
        const fmt = tenantFormatSchema.safeParse(settings.format ?? {});
        const brand = brandingSchema.safeParse(settings.branding ?? {});
        return {
            data,
            fields: fieldsByList,
            lists: listRows,
            users: new Map(userRows.map((u) => [u.id, u.name])),
            format: fmt.success ? fmt.data : tenantFormatSchema.parse({}),
            tenantName: tenantRow.name,
            branding: brand.success ? brand.data : brandingSchema.parse({}),
        };
    }

    /** El contexto de `buildWidgetReport` para unos datos ya calculados. */
    reportContext(snap: WidgetsSnapshot): ReportContext {
        const byId = new Map<number, Field>();
        for (const fs of snap.fields.values()) for (const f of fs) byId.set(f.id, f);
        const listName = new Map(snap.lists.map((l) => [l.id, l.name]));
        return {
            field: (id: unknown) => byId.get(Number(id)) as unknown as ReportField | undefined,
            userName: (id: number) => snap.users.get(id) ?? null,
            format: snap.format,
            listName: (id: number) => listName.get(id) ?? null,
        };
    }

    /**
     * v0.1.493 (ADR-S118) — El tablero entero para el PDF, en el orden en que
     * se ve: los gráficos más los títulos de sección, los textos y los
     * separadores (las imágenes y los espacios no van).
     */
    pdfBlocks(snap: DashboardSnapshot): DashboardPdfBlock[] {
        const ctx = this.reportContext(snap);
        const str = (v: unknown): string => (typeof v === 'string' ? v : '');
        const out: DashboardPdfBlock[] = [];
        for (const w of [...snap.dashboard.widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)) {
            if (w.type === 'heading') {
                if (w.title.trim() !== '') out.push({ kind: 'heading', title: w.title, subtitle: str(w.config.subtitle).trim() || null, layout: w.layout });
            } else if (w.type === 'text') {
                const text = str(w.config.text);
                if (text.trim() !== '') out.push({ kind: 'text', title: w.title.trim() || null, text, layout: w.layout });
            } else if (w.type === 'divider') {
                out.push({ kind: 'divider', layout: w.layout });
            } else if (!CONTENT_WIDGET_TYPES.includes(w.type)) {
                const report = buildWidgetReport(w, snap.data[w.id], ctx);
                if (report) out.push({ kind: 'report', report, layout: w.layout });
            }
        }
        return out;
    }

    /** Los widgets con datos como reportes legibles, en el orden en que se ven (fila, columna). */
    reports(snap: DashboardSnapshot): WidgetReport[] {
        const ctx = this.reportContext(snap);
        return [...snap.dashboard.widgets]
            .filter((w) => !CONTENT_WIDGET_TYPES.includes(w.type))
            .sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)
            .map((w) => buildWidgetReport(w, snap.data[w.id], ctx))
            .filter((r): r is WidgetReport => r !== null);
    }
}
