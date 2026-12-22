import { describe, expect, it } from 'vitest';
import type { AutomationOverview, AutomationOverviewRow } from '@imagina-base/shared';

import { matchesOverview, overviewCounts, overviewSections, sortOverview } from './automationOverview';

const row = (id: number, name: string, extra: Partial<AutomationOverviewRow> = {}): AutomationOverviewRow => ({
    id, list_id: 1, name, description: null, folder: null, trigger_type: 'record_created', action_types: ['send_email'], is_active: true,
    updated_at: '2026-12-01T00:00:00.000Z', last_run: null, waiting_runs: 0, runs: 0, failed: 0, ...extra,
});
const rows = [
    row(1, 'Recordar pago', { list_id: 2, runs: 40, failed: 3, last_run: { status: 'success', error: null, at: '2026-12-20T10:00:00.000Z' } }),
    row(2, 'Avisar al equipo', { is_active: false }),
    row(3, 'Saludar', { runs: 2, last_run: { status: 'with_errors', error: 'x', at: '2026-12-21T10:00:00.000Z' } }),
    row(4, 'Dormida'),
];
const data: AutomationOverview = {
    automations: rows,
    lists: [{ id: 2, name: 'Facturas', slug: 'facturas', icon: null, color: null }, { id: 1, name: 'Clientes', slug: 'clientes', icon: null, color: null }],
    hidden_lists: 0, active: 3, max_active: null,
};
const base = { filter: 'all', query: '', sort: 'name', group: 'list', text: () => 'Enviar un correo' } as const;

describe('todas las automatizaciones', () => {
    it('cuenta y filtra: fallas de los últimos 30 días aunque la última haya salido bien, y activas que no corren', () => {
        expect(overviewCounts(rows)).toEqual({ all: 4, active: 3, paused: 1, failed: 2, idle: 1 });
        expect(rows.filter((a) => matchesOverview(a, 'idle')).map((a) => a.id)).toEqual([4]);
    });

    it('ordena por uso, por fallas y por última corrida', () => {
        expect(sortOverview(rows, 'runs').map((a) => a.id)).toEqual([1, 3, 2, 4]);
        expect(sortOverview(rows, 'last_run').map((a) => a.id)).toEqual([3, 1, 2, 4]);
    });

    it('agrupa por lista (en orden) y busca también por la lista y por lo que hace', () => {
        expect(overviewSections(data, base).map((s) => [s.list?.name, s.items.length])).toEqual([['Clientes', 3], ['Facturas', 1]]);
        expect(overviewSections(data, { ...base, query: 'facturas correo' }).flatMap((s) => s.items.map((a) => a.id))).toEqual([1]);
        expect(overviewSections(data, { ...base, filter: 'failed', group: 'none' })[0]!.items).toHaveLength(2);
        expect(overviewSections(data, { ...base, query: 'nada' })).toEqual([]);
    });
});
