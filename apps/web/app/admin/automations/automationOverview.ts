import type { AutomationOverview, AutomationOverviewRow } from '@imagina-base/shared';

import { foldText } from '@/lib/folderSections';

/**
 * v0.1.521 — Lo que decide qué se ve en «Todas las automatizaciones»: filtro,
 * búsqueda, orden y secciones por lista. Puro, para probarlo sin la página.
 */

export type OverviewFilter = 'all' | 'active' | 'paused' | 'failed' | 'idle';
export type OverviewSort = 'name' | 'runs' | 'failed' | 'last_run';
export const OVERVIEW_SORT: readonly OverviewSort[] = ['name', 'runs', 'failed', 'last_run'];
export type OverviewGroup = 'list' | 'none';

/** Falló la última vez o alguna en los últimos 30 días. */
export function rowFails(a: AutomationOverviewRow): boolean {
    return a.failed > 0 || a.last_run?.status === 'failed' || a.last_run?.status === 'with_errors';
}

/** Está activa y no corrió en los últimos 30 días. */
export function rowIdle(a: AutomationOverviewRow): boolean {
    return a.is_active && a.runs === 0 && a.waiting_runs === 0;
}

export function matchesOverview(a: AutomationOverviewRow, f: OverviewFilter): boolean {
    if (f === 'active') return a.is_active;
    if (f === 'paused') return !a.is_active;
    if (f === 'failed') return rowFails(a);
    if (f === 'idle') return rowIdle(a);
    return true;
}

export function overviewCounts(rows: readonly AutomationOverviewRow[]): Record<OverviewFilter, number> {
    const out = { all: rows.length, active: 0, paused: 0, failed: 0, idle: 0 };
    for (const a of rows) {
        out[a.is_active ? 'active' : 'paused']++;
        if (rowFails(a)) out.failed++;
        if (rowIdle(a)) out.idle++;
    }
    return out;
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

export function sortOverview(rows: readonly AutomationOverviewRow[], by: OverviewSort): AutomationOverviewRow[] {
    const at = (a: AutomationOverviewRow): number => (a.last_run ? Date.parse(a.last_run.at) : 0);
    const name = (x: AutomationOverviewRow, y: AutomationOverviewRow): number => collator.compare(x.name, y.name) || x.id - y.id;
    return [...rows].sort((x, y) => {
        if (by === 'runs') return y.runs - x.runs || name(x, y);
        if (by === 'failed') return y.failed - x.failed || name(x, y);
        if (by === 'last_run') return at(y) - at(x) || name(x, y);
        return name(x, y);
    });
}

export interface OverviewSection {
    key: string;
    list: AutomationOverview['lists'][number] | null;
    items: AutomationOverviewRow[];
}

/** Filtra, busca (nombre, descripción, carpeta, lista y lo que hace) y arma las secciones. */
export function overviewSections(
    data: AutomationOverview,
    opts: { filter: OverviewFilter; query: string; sort: OverviewSort; group: OverviewGroup; text: (a: AutomationOverviewRow) => string },
): OverviewSection[] {
    const lists = new Map(data.lists.map((l) => [l.id, l]));
    const words = foldText(opts.query).trim().split(/\s+/).filter(Boolean);
    const rows = sortOverview(
        data.automations.filter((a) => {
            if (!matchesOverview(a, opts.filter)) return false;
            if (words.length === 0) return true;
            const hay = foldText([a.name, a.description ?? '', a.folder ?? '', lists.get(a.list_id)?.name ?? '', opts.text(a)].join(' '));
            return words.every((w) => hay.includes(w));
        }),
        opts.sort,
    );
    if (rows.length === 0) return [];
    if (opts.group === 'none') return [{ key: 'all', list: null, items: rows }];
    return [...data.lists]
        .sort((x, y) => collator.compare(x.name, y.name))
        .map((l) => ({ key: `list:${l.id}`, list: l, items: rows.filter((a) => a.list_id === l.id) }))
        .filter((s) => s.items.length > 0);
}
