import { describe, expect, it } from 'vitest';
import type { BackgroundJobDto } from '@imagina-base/shared';

import { jobCounts, jobFileLabel, jobProgressText, jobResultText, jobStatusText, jobTone, jobUndoLabel } from './jobText';

const NOW = Date.parse('2026-12-23T12:00:00Z');

function job(patch: Partial<BackgroundJobDto>): BackgroundJobDto {
    return {
        id: 1,
        kind: 'bulk_edit',
        title: 'Cambiar 400 registros',
        list: { id: 5, slug: 'clientes', name: 'Clientes' },
        status: 'done',
        done: 400,
        total: 400,
        stopping: false,
        error: null,
        result: { changed: 400, created: 0, unchanged: 0, unmatched: 0, failed: 0, failures: [] },
        file: null,
        edit_id: 9,
        created_at: '2026-12-23T11:50:00.000Z',
        started_at: '2026-12-23T11:59:00.000Z',
        finished_at: null,
        ...patch,
    };
}

describe('textos de una tarea en segundo plano', () => {
    it('cuenta lo que hizo, también una importación (que guarda otro resultado)', () => {
        const imported = job({ kind: 'import_create', result: { imported: 4150, error_count: 50, errors: [{ row: 9, message: 'Fecha: no se reconoce.' }] } });
        expect(jobCounts(imported)).toMatchObject({ created: 4150, failed: 50, failures: [{ ref: 9, message: 'Fecha: no se reconoce.' }] });
        expect(jobResultText(imported)).toMatch(/4.150 registros nuevos · 50 filas con problema/);
        expect(jobResultText(job({}))).toBe('400 registros cambiados');
        expect(jobTone(imported)).toBe('warn');
        expect(jobTone(job({}))).toBe('ok');
        expect(jobStatusText(imported)).toBe('Terminó, con filas por revisar');
    });

    it('el avance dice cuánto falta sólo cuando ya se puede estimar', () => {
        const running = job({ status: 'running', result: null, done: 100 });
        expect(jobProgressText(running, NOW)).toMatch(/100 de 400 · faltan cerca de 3 minutos/);
        expect(jobProgressText({ ...running, done: 2 }, NOW)).toBe('2 de 400');
        expect(jobProgressText({ ...running, total: 0, done: 0 }, NOW)).toBe('Preparando…');
        expect(jobProgressText({ ...running, stopping: true }, NOW)).toMatch(/Deteniendo/);
        expect(jobProgressText({ ...running, status: 'queued' }, NOW)).toMatch(/En espera/);
    });

    it('si el archivo no trae todas las filas por corregir, lo dice', () => {
        const file = { name: 'filas.xlsx', size: 1000, rows: 5000, expires_at: null } as unknown as BackgroundJobDto['file'];
        const result = { imported: 1, error_count: 6751, errors: [] };
        expect(jobFileLabel(job({ kind: 'import_create', file, result }))).toMatch(/las primeras 5.000 filas/);
        expect(jobFileLabel(job({ kind: 'import_create', file, result: { ...result, error_count: 5000 } }))).toMatch(/^Descargar las 5.000 filas/);
        expect(jobFileLabel(job({ kind: 'export', file }))).toBe('Descargar');
        expect(jobUndoLabel(job({ kind: 'import_create' }))).toBe('Deshacer esta importación');
    });
});
