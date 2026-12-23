import { describe, expect, it } from 'vitest';

import { backgroundJobEta, createBackgroundJobSchema } from './background-jobs';
import { BULK_EDIT_MAX_TARGET } from './bulk-edit';
import { IMPORT_BACKGROUND_MAX_ROWS } from './import';

const ids = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

describe('trabajos en segundo plano: qué se puede pedir', () => {
    it('lo que se importó de una vez se puede deshacer de una vez', () => {
        const revert = { kind: 'bulk_revert', list: 'clientes', edit_id: 9 };
        expect(createBackgroundJobSchema.safeParse({ ...revert, item_ids: ids(IMPORT_BACKGROUND_MAX_ROWS) }).success).toBe(true);
        expect(createBackgroundJobSchema.safeParse({ ...revert, item_ids: ids(IMPORT_BACKGROUND_MAX_ROWS + 1) }).success).toBe(false);
    });

    it('una edición tiene el tope de siempre', () => {
        const remove = { kind: 'bulk_structure', list: 'clientes', action: 'delete' };
        expect(createBackgroundJobSchema.safeParse({ ...remove, ids: ids(BULK_EDIT_MAX_TARGET) }).success).toBe(true);
        expect(createBackgroundJobSchema.safeParse({ ...remove, ids: ids(BULK_EDIT_MAX_TARGET + 1) }).success).toBe(false);
    });

    it('cuánto falta se dice cuando ya hay con qué estimarlo', () => {
        const at = '2026-12-23T12:00:00.000Z';
        const now = Date.parse(at) + 60_000;
        expect(backgroundJobEta({ status: 'running', started_at: at, done: 100, total: 300 }, now)).toBe(120);
        expect(backgroundJobEta({ status: 'running', started_at: at, done: 1, total: 300 }, now)).toBeNull();
        expect(backgroundJobEta({ status: 'done', started_at: at, done: 300, total: 300 }, now)).toBeNull();
    });
});
