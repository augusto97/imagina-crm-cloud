import type { AggregatesResponse } from '@/hooks/useAggregates';
import { cn } from '@/lib/utils';
import type { RecordEntity } from '@/types/record';

import { FooterAggregateCell, type AggregateKind } from '../views/FooterAggregateCell';
import { rowTintStyle, cellTintStyle, type RowColors } from './colorRules';
import type { GridBodyRow } from './GridBody';
import { PrintedValue } from './GridRow';
import type { GridFrame } from './useGridFrame';
import { PRINT_PART_WIDTH, printParts } from './windowing';

interface GridPrintProps {
    frame: GridFrame;
    rows: readonly GridBodyRow[];
    colors: ReadonlyMap<RecordEntity['id'], RowColors>;
    kinds?: Readonly<Record<string, string>>;
    totals: AggregatesResponse['totals'] | undefined;
    totalCount: number;
}

/**
 * La tabla en papel: todas las filas cargadas, sólo los valores (sin casillas ni
 * botones). Va aparte de la que se usa, que en pantalla dibuja nada más lo que
 * se ve y sigue como estaba al volver de imprimir. El encabezado se repite en
 * cada hoja y, si las columnas no entran a lo ancho, siguen en otra tabla con
 * la primera columna repetida.
 */
export function GridPrint({ frame, rows, colors, kinds, totals, totalCount }: GridPrintProps): JSX.Element {
    const { columns, widths, wrapText } = frame;
    return (
        <div aria-hidden className="imcrm-table-print" data-testid="imcrm-table-print">
            {printParts(widths).map((part) => {
                const total = part.reduce((sum, i) => sum + widths[i]!, 0);
                return (
                    <table
                        key={part[1] ?? 0}
                        className={cn(frame.tableClassName, 'imcrm-wrap-cells')}
                        style={{ tableLayout: 'fixed', width: '100%', zoom: Math.min(1, (0.8 * PRINT_PART_WIDTH) / total) }}
                    >
                        <colgroup>
                            {part.map((i) => (
                                <col key={i} style={{ width: `${(100 * widths[i]!) / total}%` }} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                {part.map((i) => (
                                    <th key={i} className="imcrm-px-2 imcrm-py-1.5 imcrm-text-left imcrm-align-bottom imcrm-text-[12px] imcrm-font-semibold imcrm-break-words">
                                        {columns[i]!.label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ record, depth }) => {
                                const tint = colors.get(record.id);
                                return (
                                    <tr key={`${depth}:${record.id}`} style={rowTintStyle(tint?.row ?? null)} className={cn(tint?.row && 'imcrm-tinted-row')}>
                                        {part.map((i) => {
                                            const c = columns[i]!;
                                            const own = c.field ? tint?.cells.get(c.field.id) : undefined;
                                            return (
                                                <td
                                                    key={i}
                                                    style={{ ...cellTintStyle(own), ...(i === 0 && depth > 0 ? { paddingLeft: 24 } : {}) }}
                                                    className={cn('imcrm-px-2 imcrm-py-1.5 imcrm-align-top', own && 'imcrm-tinted-cell', i === 0 && 'imcrm-font-medium')}
                                                >
                                                    <PrintedValue column={c} record={record} full={wrapText} />
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                            {part.some((i) => kinds?.[columns[i]!.id] !== undefined) && (
                                <tr>
                                    {part.map((i) => {
                                        const c = columns[i]!;
                                        const kind = kinds?.[c.id] as AggregateKind | undefined;
                                        return (
                                            <td key={i} className="imcrm-px-1 imcrm-py-1">
                                                {kind !== undefined && (
                                                    <FooterAggregateCell field={c.field} totalCount={totalCount} agg={c.field ? totals?.[c.field.slug] : undefined} kind={kind} onChange={noop} />
                                                )}
                                            </td>
                                        );
                                    })}
                                </tr>
                            )}
                        </tbody>
                    </table>
                );
            })}
        </div>
    );
}

const noop = (): void => undefined;
