import { ForbiddenException } from '@nestjs/common';
import type { CreateBackgroundJobInput } from '@imagina-base/shared';
import { can, canAny } from '../authz/can';
import type { BulkStructureService } from '../records/bulk-structure.service';
import type { Actor } from '../records/records.service';

/** Marca en Redis: la persona está mirando el avance de este trabajo. */
export const watchKey = (jobId: number): string => `job:watch:${jobId}`;

/**
 * El permiso para la acción, con las MISMAS reglas que su endpoint directo. Se
 * revisa al pedirlo y otra vez en cada turno (con el acceso vigente).
 */
export function assertJobAllowed(actor: Actor, input: CreateBackgroundJobInput, structure: Pick<BulkStructureService, 'assertCan'>): void {
    switch (input.kind) {
        case 'import_create':
        case 'import_update':
            if (!can(actor, 'import_records')) throw forbidden('Tu rol no puede importar registros.');
            return;
        case 'export':
            if (!can(actor, 'export_records')) throw forbidden('Tu rol no puede exportar registros.');
            return;
        case 'bulk_structure':
            structure.assertCan(actor, input.action, false);
            return;
        case 'bulk_edit':
        case 'bulk_revert':
            if (!canAny(actor, ['edit_records', 'edit_own_records'])) throw forbidden('Tu rol no puede editar registros.');
    }
}

export function readOnlyError(): ForbiddenException {
    return new ForbiddenException({ code: 'workspace_read_only', message: 'La empresa está en solo lectura por el estado de facturación', data: { status: 403 } });
}

export function forbidden(message: string): ForbiddenException {
    return new ForbiddenException({ code: 'forbidden', message, data: { status: 403 } });
}

export function jobTitle(input: CreateBackgroundJobInput): string {
    const rows = (n: number): string => `${n.toLocaleString('es-CO')} ${n === 1 ? 'registro' : 'registros'}`;
    switch (input.kind) {
        case 'import_create':
            return input.file_name ? `Importar ${input.file_name}` : 'Importar un archivo';
        case 'import_update':
            return input.file_name ? `Actualizar desde ${input.file_name}` : 'Actualizar desde un archivo';
        case 'bulk_edit':
            return `Cambiar ${rows(input.ids.length)}`;
        case 'bulk_structure':
            return `${input.action === 'delete' ? 'Eliminar' : input.action === 'move' ? 'Mover' : 'Duplicar'} ${rows(input.ids.length)}`;
        case 'bulk_revert':
            return `Deshacer un cambio en ${rows(input.item_ids.length)}`;
        case 'export':
            return input.format === 'xlsx' ? 'Exportar a Excel' : 'Exportar a CSV';
    }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Postgres no guarda en JSON el carácter nulo ni medio emoji: un archivo dañado los trae. */
export function storable(value: unknown): unknown {
    if (typeof value === 'string') {
        // eslint-disable-next-line no-control-regex
        const clean = value.includes('\u0000') ? value.replace(/\u0000/g, '') : value;
        return clean.replace(LONE_SURROGATE, '\uFFFD');
    }
    if (Array.isArray(value)) return typeof value[0] === 'number' ? value : value.map(storable);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, storable(v)]));
    return value;
}
