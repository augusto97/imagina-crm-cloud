import { BadRequestException, Controller, ForbiddenException, Get, HttpException, HttpStatus, Logger, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { filterTreeSchema, type FilterGroup } from '@imagina-base/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesGuard } from '../authz/capabilities.guard';
import { RequireCapability } from '../authz/require-capability.decorator';
import type { Actor } from '../records/records.service';
import { contentDispositionHeader } from '../files/safe-content-type';
import { AllowLocked } from '../tenancy/allow-locked.decorator';
import { TenantGuard } from '../tenancy/tenant.guard';
import { ExportService } from './export.service';
import { aclOf } from '../tenancy/acl-of';
import { can } from '../authz/can';
import { ExportAborted, ExportSlots, MAX_EXPORTS_PER_TENANT } from './export-slots';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Export de una lista. GET → sigue disponible en solo-lectura por impago
 * (ADR-S09). Requiere export_records. Tres formatos:
 *  - default: bundle JSON de intercambio (CONTRACT §11, STANDALONE §16).
 *  - `?format=csv`: CSV con selección de campos/delimiter/filtro — lo que
 *    usa el diálogo "Exportar" del admin. Respeta el ACL por rol.
 *  - `?format=xlsx` (v0.1.299): la misma vista como planilla de Excel, con
 *    tipos reales (montos, fechas, porcentajes, duraciones). Mismo ACL.
 *
 * SEC-10: todos se STREAMEAN (keyset) → sin OOM en listas grandes.
 */
// v0.1.338 (ADR-S87) — con la empresa pausada se siguen pudiendo descargar
// los datos (ADR-S09).
@AllowLocked()
@Controller('lists/:list/export')
@UseGuards(SessionGuard, TenantGuard, CapabilitiesGuard)
export class ExportController {
    private readonly logger = new Logger(ExportController.name);

    constructor(private readonly exportService: ExportService) {}

    private readonly slots = new ExportSlots();

    @Get()
    @RequireCapability('export_records')
    async export(
        @Req() req: FastifyRequest,
        @Param('list') list: string,
        @Res() reply: FastifyReply,
        @Query('format') format?: string,
        @Query('fields') fields?: string,
        @Query('delimiter') delimiter?: string,
        @Query('with_bom') withBom?: string,
        @Query('filter_tree') rawFilterTree?: string,
        @Query('search') search?: string,
        @Query('sort') sort?: string,
        @Query('subtasks') subtasks?: string,
        @Query('sheet') sheet?: string,
        @Query('with_id') withId?: string,
        @Query('freeze') freeze?: string,
    ): Promise<void> {
        // Cada exportación recorre la lista entera en este proceso: como mucho
        // dos a la vez por empresa (la tercera espera a que termine una).
        const release = this.slots.take(req.tenant!.tenantId);
        if (!release) {
            throw new HttpException(
                {
                    code: 'too_many_exports',
                    message: `Tu empresa ya tiene ${MAX_EXPORTS_PER_TENANT} exportaciones en curso. Espera a que termine una y vuelve a intentarlo.`,
                    data: { status: 429 },
                },
                HttpStatus.TOO_MANY_REQUESTS,
            );
        }
        try {
            await this.run(req, list, reply, format, fields, delimiter, withBom, rawFilterTree, search, sort, subtasks, sheet, withId, freeze);
        } catch (err) {
            // Cerraron la pestaña a mitad de la descarga: se deja de armar el archivo.
            if (err instanceof ExportAborted) return;
            // v0.1.525 — el archivo ya había empezado a bajar: no se puede
            // responder otra cosa, así que se corta la conexión y el navegador
            // marca la descarga como fallida (antes quedaba «descargando» para
            // siempre, sin decir nada).
            if (!reply.raw.headersSent) throw err;
            this.logger.error(`Exportación de la lista ${list} cortada a mitad: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            reply.raw.destroy();
        } finally {
            release();
        }
    }

    private async run(
        req: FastifyRequest,
        list: string,
        reply: FastifyReply,
        format?: string,
        fields?: string,
        delimiter?: string,
        withBom?: string,
        rawFilterTree?: string,
        search?: string,
        sort?: string,
        subtasks?: string,
        sheet?: string,
        withId?: string,
        freeze?: string,
    ): Promise<void> {
        const actor: Actor = { userId: req.authUserId!, role: req.tenant!.role, ...aclOf(req) };
        const fieldIds = (fields ?? '')
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0);
        // v0.1.299 — `subtasks=0` exporta sólo el primer nivel.
        const includeSubtasks = subtasks !== '0' && subtasks !== 'false';
        const view = {
            fieldIds,
            filterTree: parseFilterTree(rawFilterTree),
            // v0.1.286 — el archivo trae lo que se VE: con la búsqueda
            // y el orden de la vista (el whitelist lo aplica el listado).
            search: typeof search === 'string' && search.trim() !== '' ? search.slice(0, 200) : undefined,
            sort: typeof sort === 'string' && sort.length <= 500 ? sort : undefined,
            includeSubtasks,
        };

        if (format === 'xlsx') {
            const freezeCols = Number(freeze);
            await this.exportService.streamXlsxExport(
                req.tenant!.tenantId,
                actor,
                list,
                {
                    ...view,
                    sheetName: typeof sheet === 'string' && sheet.trim() !== '' ? sheet.slice(0, 200) : undefined,
                    withId: withId === '1' || withId === 'true',
                    freezeColumns: Number.isInteger(freezeCols) && freezeCols > 0 ? Math.min(freezeCols, 20) : 0,
                },
                (asciiName, displayName) =>
                    reply.raw.writeHead(200, {
                        'content-type': XLSX_MIME,
                        // El nombre con acentos viaja en `filename*` (RFC 5987).
                        'content-disposition': contentDispositionHeader('attachment', displayName).replace(
                            /filename="[^"]*"/,
                            `filename="${asciiName}"`,
                        ),
                        'cache-control': 'no-store',
                    }),
                (chunk) => writeWithBackpressure(reply.raw, chunk),
            );
            reply.raw.end();
            return;
        }

        if (format === 'csv') {
            await this.exportService.streamCsvExport(
                req.tenant!.tenantId,
                actor,
                list,
                {
                    ...view,
                    delimiter: delimiter === ';' ? ';' : ',',
                    withBom: withBom === '1' || withBom === 'true',
                },
                (filename) =>
                    reply.raw.writeHead(200, {
                        'content-type': 'text/csv; charset=utf-8',
                        'content-disposition': `attachment; filename="${filename}"`,
                    }),
                (chunk) => writeWithBackpressure(reply.raw, chunk),
            );
            reply.raw.end();
            return;
        }

        // SEC-25 (v0.1.226): el bundle JSON es la copia ESTRUCTURAL de la lista
        // (todos los registros con todos sus campos + settings: permisos,
        // plantilla del portal, publicación). No pasa por el ACL por lista, así
        // que es para quien administra listas; el resto exporta en CSV, que sí
        // respeta su scope y sus campos ocultos.
        if (!can(req.tenant!, 'manage_lists')) {
            throw new ForbiddenException({
                code: 'export_json_requires_manage_lists',
                message: 'El export completo (JSON) es para quien administra listas; exporta en CSV',
                data: { status: 403 },
            });
        }
        // `new Date()` aquí es válido (código de app, no workflow script).
        await this.exportService.streamExport(
            req.tenant!.tenantId,
            list,
            new Date().toISOString(),
            (chunk) => {
                // Con el primer pedazo: si la lista no existe, todavía se puede decir.
                if (!reply.raw.headersSent) {
                    reply.raw.writeHead(200, {
                        'content-type': 'application/json; charset=utf-8',
                        'content-disposition': 'attachment; filename="export.json"',
                    });
                }
                return writeWithBackpressure(reply.raw, chunk);
            },
        );
        reply.raw.end();
    }
}

/**
 * v0.1.252 — respeta la contrapresión del socket: si `write` devuelve false
 * (el buffer del cliente está lleno) se espera a `drain`. Sin esto, con un
 * cliente lento el archivo ENTERO quedaba acumulado en la memoria del proceso.
 */
function writeWithBackpressure(raw: NodeJS.WritableStream & { destroyed?: boolean }, chunk: string | Uint8Array): Promise<void> | void {
    // La conexión se cerró: se corta la exportación (antes seguía recorriendo
    // la lista hasta el final para nadie).
    if (raw.destroyed) throw new ExportAborted();
    if (raw.write(chunk)) return;
    return new Promise<void>((resolve) => {
        const done = (): void => {
            raw.off('drain', done);
            raw.off('close', done);
            resolve();
        };
        raw.once('drain', done);
        raw.once('close', done);
    });
}

/** Parsea y valida el `filter_tree` JSON del query param (whitelist Zod). */
function parseFilterTree(raw: string | undefined): FilterGroup | undefined {
    if (raw === undefined || raw.trim() === '') return undefined;
    let candidate: unknown;
    try {
        candidate = JSON.parse(raw);
    } catch {
        throw invalidFilter();
    }
    const parsed = filterTreeSchema.safeParse(candidate);
    if (!parsed.success) throw invalidFilter();
    return parsed.data;
}

function invalidFilter(): BadRequestException {
    return new BadRequestException({
        code: 'invalid_filter',
        message: 'El filtro no se pudo leer. Quítalo y vuelve a armarlo.',
        data: { status: 400 },
    });
}
