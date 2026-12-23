import { useContext, useMemo } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';

import { renderCellValue } from '@/admin/records/renderCellValue';
import { useFields } from '@/hooks/useFields';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { useWidgetData, WidgetDataOverrideContext } from '@/hooks/useDashboards';
import { fetchRelationTitles, relationIds, relationTarget, type RelationTitles } from '@/hooks/useRelationTitles';
import type { FieldEntity } from '@/types/field';
import type { WidgetSpec } from '@/types/dashboard';

import { WidgetError } from './WidgetError';
import { CompareBadge, RowDelta } from './CompareParts';
import { compareTooltip, deltaView, diffText, isReadyCompare, widgetCompareOf } from './compareView';
import { formatMetricValue } from './widgetFormat';
import { useWidgetSubtitle, WidgetHeader } from './WidgetHeader';

interface TableWidgetProps {
    dashboardId: number;
    widget: WidgetSpec;
}

interface Column {
    label: string;
    slug: string;
    type: string;
    id?: number;
}

/**
 * Top N rows ordenados por un campo. Útil como "leaderboard" o
 * "últimos N records". El backend devuelve `{columns, rows}`.
 *
 * v0.1.286 — cada celda se pinta con el MISMO render de la tabla de
 * registros (`renderCellValue`): chips de opciones con su color (antes un
 * multi_select salía "promo,vip"), el NOMBRE de la persona y del archivo (no
 * su id), monedas/calculados/rollups con su formato, estrellas, porcentajes.
 */
export function TableWidget({ dashboardId, widget }: TableWidgetProps): JSX.Element {
    const data = useWidgetData(dashboardId, widget.id);
    const fields = useFields(widget.list_id > 0 ? widget.list_id : undefined);
    const subtitle = useWidgetSubtitle(widget);

    return (
        <div className="imcrm-flex imcrm-h-full imcrm-flex-col imcrm-gap-3">
            <WidgetHeader title={widget.title || __('Top registros')} subtitle={subtitle} right={<CompareBadge compare={widgetCompareOf(data.data)} />} />

            <div className="imcrm-flex imcrm-flex-1 imcrm-min-h-0 imcrm-flex-col imcrm-overflow-auto imcrm-rounded-xl imcrm-border imcrm-border-border/70">
                {data.isLoading ? (
                    <div className="imcrm-flex imcrm-flex-1 imcrm-items-center imcrm-justify-center imcrm-py-6">
                        <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin imcrm-text-muted-foreground" />
                    </div>
                ) : loadFailed(data) ? (
                    <WidgetError error={data.error} />
                ) : data.data && 'rows' in data.data ? (
                    <Body
                        columns={data.data.columns as Column[]}
                        rows={data.data.rows}
                        fields={fields.data ?? []}
                    />
                ) : null}
            </div>
            {/* v0.1.462 — los totales del período contra los de antes. */}
            <TableCompareTotals compare={widgetCompareOf(data.data)} fields={fields.data ?? []} />
        </div>
    );
}

function Body({
    columns,
    rows,
    fields,
}: {
    columns: Column[];
    rows: Array<{ id: number; fields: Record<string, unknown> }>;
    fields: FieldEntity[];
}): JSX.Element {
    const byId = new Map(fields.map((f) => [f.id, f]));
    const bySlug = new Map(fields.map((f) => [f.slug, f]));
    const titles = useRelationColumnTitles(columns, rows, fields);
    // v0.1.478 — una columna sin NINGÚN dato en las filas que se ven sólo
    // agrega «—» a la tabla: no se dibuja (con datos, vuelve sola).
    const shown = rows.length === 0 ? columns : columns.filter((col) => rows.some((r) => !isBlank(r.fields[col.slug])));
    if (rows.length === 0) {
        return (
            <p className="imcrm-py-6 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                {__('Sin datos.')}
            </p>
        );
    }

    return (
        <table className="imcrm-w-full imcrm-text-sm">
            <thead className="imcrm-sticky imcrm-top-0 imcrm-z-[1] imcrm-bg-muted">
                <tr className="imcrm-border-b imcrm-border-border/70">
                    {shown.map((col) => (
                        <th
                            key={col.slug}
                            scope="col"
                            className={`imcrm-whitespace-nowrap imcrm-px-3 imcrm-py-2.5 imcrm-text-[12px] imcrm-font-medium imcrm-text-muted-foreground ${isNumericColumn(col) ? 'imcrm-text-right' : 'imcrm-text-left'}`}
                        >
                            {col.label}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr
                        key={row.id}
                        className="imcrm-border-t imcrm-border-border/50 hover:imcrm-bg-accent/40"
                    >
                        {shown.map((col) => {
                            const field = (col.id !== undefined ? byId.get(col.id) : undefined) ?? bySlug.get(col.slug);
                            return (
                                <td
                                    key={col.slug}
                                    className={`imcrm-max-w-[260px] imcrm-whitespace-nowrap imcrm-px-3 imcrm-py-2.5 imcrm-align-middle imcrm-text-[13px]${isNumericColumn(col) ? ' imcrm-text-right imcrm-font-medium imcrm-tabular-nums' : ''}`}
                                >
                                    <div className={`imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-overflow-hidden${isNumericColumn(col) ? ' imcrm-justify-end' : ''}`}>
                                        {cell(col, row.fields[col.slug], field, titles.get(col.slug))}
                                    </div>
                                </td>
                            );
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/**
 * v0.1.371 — Los títulos de los registros vinculados de las columnas de
 * relación (una consulta por columna, con todos los ids de la tabla), como en
 * la tabla de registros. Dentro de un tablero público, el portal o la ficha
 * (`WidgetDataOverrideContext`) no se piden: ahí no hay sesión del equipo.
 */
function useRelationColumnTitles(
    columns: Column[],
    rows: Array<{ id: number; fields: Record<string, unknown> }>,
    fields: FieldEntity[],
): Map<string, RelationTitles> {
    const qc = useQueryClient();
    const override = useContext(WidgetDataOverrideContext);
    const specs = useMemo(() => {
        if (override) return [];
        const out: Array<{ slug: string; target: number; ids: number[] }> = [];
        for (const col of columns) {
            if (col.type !== 'relation') continue;
            const f = fields.find((x) => (col.id !== undefined && x.id === col.id) || x.slug === col.slug);
            const target = f ? relationTarget(f) : null;
            if (!target) continue;
            const ids = new Set<number>();
            for (const r of rows) for (const id of relationIds(r.fields[col.slug])) ids.add(id);
            if (ids.size > 0) out.push({ slug: col.slug, target, ids: [...ids].sort((a, b) => a - b) });
        }
        return out;
    }, [columns, rows, fields, override]);
    const results = useQueries({
        queries: specs.map((s) => ({
            queryKey: ['relation-titles', String(s.target), s.ids.join(',')],
            queryFn: () => fetchRelationTitles(qc, s.target, s.ids),
            staleTime: 30_000,
        })),
    });
    const sig = results.map((r) => r.dataUpdatedAt).join(',');
    return useMemo(() => {
        const m = new Map<string, RelationTitles>();
        specs.forEach((s, i) => {
            const d = results[i]?.data;
            if (d) m.set(s.slug, d);
        });
        return m;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [specs, sig]);
}

function cell(col: Column, value: unknown, field: FieldEntity | undefined, titles?: RelationTitles): React.ReactNode {
    if (col.type === 'relation') {
        const ids = relationIds(value);
        const n = ids.length;
        if (n === 0) return <span className="imcrm-text-muted-foreground">—</span>;
        const names = titles ? ids.map((id) => titles[id]).filter((t): t is string => typeof t === 'string' && t !== '') : [];
        if (names.length > 0) {
            const shown = names.slice(0, 2).join(', ');
            return <span className="imcrm-truncate">{n > 2 ? `${shown} ${sprintf(__('+%d'), n - 2)}` : shown}</span>;
        }
        return n === 1 ? __('1 vinculado') : sprintf(__('%d vinculados'), n);
    }
    if (field) return renderCellValue(field, value);
    if (value === null || value === undefined || value === '') {
        return <span className="imcrm-text-muted-foreground">—</span>;
    }
    return Array.isArray(value) ? value.join(', ') : String(value);
}

/**
 * v0.1.462 — Pie de la tabla con «Comparar con…»: cuántos registros y la suma
 * de cada columna numérica del período, contra el período de antes.
 */
function TableCompareTotals({ compare, fields }: { compare: ReturnType<typeof widgetCompareOf>; fields: FieldEntity[] }): JSX.Element | null {
    if (!isReadyCompare(compare) || !Array.isArray(compare.totals)) return null;
    const totals = compare.totals as Array<{ key: string; label: string; field_id: number | null; value: number; previous: number }>;
    if (totals.length === 0) return null;
    const byId = new Map(fields.map((f) => [f.id, f]));
    return (
        <div className="imcrm-flex imcrm-shrink-0 imcrm-flex-wrap imcrm-gap-x-4 imcrm-gap-y-1 imcrm-text-[11px]" data-testid="imcrm-table-compare">
            {totals.map((t) => {
                const field = t.field_id !== null ? byId.get(t.field_id) : undefined;
                const fmt = (n: number): string => formatMetricValue(n, t.field_id === null ? 'count' : 'sum', field);
                const d = deltaView(t.value, t.previous, compare.invert === true);
                return (
                    <span
                        key={t.key}
                        className="imcrm-inline-flex imcrm-items-baseline imcrm-gap-1"
                        title={compareTooltip({ compare, name: t.label, nowText: fmt(t.value), beforeText: fmt(t.previous), diff: d ? diffText(d.diff, fmt) : null, delta: d?.text ?? null })}
                    >
                        <span className="imcrm-text-muted-foreground">{t.label}:</span>
                        <span className="imcrm-font-semibold imcrm-tabular-nums imcrm-text-foreground">{fmt(t.value)}</span>
                        <span className="imcrm-text-muted-foreground">{__('antes')} {fmt(t.previous)}</span>
                        <RowDelta current={t.value} previous={t.previous} invert={compare.invert === true} />
                    </span>
                );
            })}
        </div>
    );
}

/** v0.1.478 — ¿Está vacío el valor de una celda? (`null`, texto vacío o lista vacía). */
export function isBlank(v: unknown): boolean {
    if (v === null || v === undefined) return true;
    if (typeof v === 'string') return v.trim() === '';
    if (Array.isArray(v)) return v.length === 0;
    return false;
}

/** v0.1.478 — Las columnas de números van a la derecha (se comparan de un vistazo). */
function isNumericColumn(col: Column): boolean {
    return col.type === 'number' || col.type === 'currency' || col.type === 'percent' || col.type === 'duration';
}
