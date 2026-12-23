import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatDuration } from '@imagina-base/shared';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AggregateBag } from '@/hooks/useAggregates';
import { asDisplayField } from '@/lib/fieldTypeCatalog';
import { fieldPrecision } from '@/lib/fieldNumberFormat';
import { formatNumber } from '@/lib/tenantFormat';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

/**
 * Slug de cada cálculo posible. Lo persistimos en
 * `view.config.footer_aggregates[columnId]` (el user elige uno por
 * columna, opcionalmente — por default no hay nada y la cell muestra
 * "Calcular").
 */
export type AggregateKind =
    | 'count'
    | 'count_unique'
    | 'count_empty'
    | 'pct_empty'
    | 'pct_filled'
    | 'sum'
    | 'avg'
    | 'min'
    | 'max'
    | 'range'
    | 'date_min'
    | 'date_max'
    | 'date_range';

const NUMERIC_TYPES = new Set(['number', 'currency', 'rating', 'percent', 'duration', 'time_tracked', 'checklist_progress']);
/** Operaciones de `computed` con valor numérico en SQL (espejo de `computed-sql.ts`). */
const NUMERIC_COMPUTED_OPS = new Set(['sum', 'product', 'subtract', 'divide', 'abs']);

/**
 * v0.1.286 — ¿la columna se suma/promedia? Además de los tipos numéricos,
 * un `computed` numérico (el backend lo compila a SQL desde v0.1.229) y un
 * `rollup` que da un número (contar/sumar/promediar, o mín/máx de un número).
 */
export function footerIsNumeric(field: Pick<FieldEntity, 'type' | 'config' | 'through' | 'formula'>): boolean {
    if (NUMERIC_TYPES.has(field.type)) return true;
    // Fórmulas (A1): las que el servidor compila a SQL y dan un número.
    if (field.type === 'formula') {
        const info = field.formula;
        return !!info && info.sql && ['number', 'currency', 'percent', 'duration'].includes(info.result_type);
    }
    const op = (field.config as { operation?: unknown } | null | undefined)?.operation;
    if (field.type === 'computed') return typeof op === 'string' && NUMERIC_COMPUTED_OPS.has(op);
    if (field.type === 'rollup') {
        if (op === 'count' || op === 'sum' || op === 'avg') return true;
        const target = field.through?.target_field?.type;
        return (op === 'min' || op === 'max') && target !== undefined && NUMERIC_TYPES.has(target);
    }
    return false;
}

/**
 * v0.1.286 — columnas que el pie puede calcular: todo lo que vive en el
 * registro salvo relación y lookup (listas de valores); de los `computed`,
 * sólo los numéricos (los demás no tienen valor en SQL: el pie mentía).
 */
export function footerIsAggregatable(field: Pick<FieldEntity, 'type' | 'config' | 'through' | 'formula'>): boolean {
    if (field.type === 'relation' || field.type === 'lookup') return false;
    // Fórmulas (A1): sólo si compila a SQL (si no, no hay valor en la base).
    if (field.type === 'formula') return field.formula?.sql === true;
    if (field.type === 'computed') return footerIsNumeric(field);
    return true;
}

interface FooterAggregateCellProps {
    field: FieldEntity | null;
    /** Total de records (para porcentajes). */
    totalCount: number;
    /** Datos crudos del endpoint para esta columna. */
    agg: AggregateBag | undefined;
    /** Kind elegido por el user (o `undefined` = sin cálculo). */
    kind: AggregateKind | undefined;
    /** Cuando el user elige un kind o lo quita. */
    onChange: (kind: AggregateKind | undefined) => void;
    /**
     * Señal para ABRIR el menú desde afuera (v0.1.160): el item "Calcular"
     * del menú de la columna manda el usuario aquí, que es donde el cálculo
     * realmente se elige. Cambia de valor en cada pedido.
     */
    openSignal?: number;
}

/**
 * Cell del footer estilo ClickUp: por defecto muestra "Calcular ▾"
 * (clickable, casi-invisible). Cuando el user elige un kind, la
 * cell muestra el resultado calculado. La opción persiste por
 * columna en el saved view.
 *
 * El menú se agrupa en categorías (Recuento / Porcentual /
 * Numéricos / Fechas) según el tipo del field. Los items
 * disponibles dependen del tipo:
 *  - number/currency → Recuento, Porcentual, Numéricos
 *  - date/datetime   → Recuento, Porcentual, Fechas
 *  - select/text/etc → Recuento, Porcentual
 *  - checkbox        → Recuento (true/false), Porcentual
 *
 * Para columnas no-field (id, updated_at) o tipo `relation`/
 * `computed` no mostramos nada — esa cell del footer queda vacía.
 */
export function FooterAggregateCell({
    field,
    totalCount,
    agg,
    kind,
    onChange,
    openSignal,
}: FooterAggregateCellProps): JSX.Element | null {
    const [open, setOpen] = useState(false);
    const lastSignal = useRef(openSignal);
    const triggerRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (openSignal !== undefined && openSignal !== lastSignal.current) {
            lastSignal.current = openSignal;
            // Se pidió desde la cabecera: en una lista larga el pie está mucho más
            // abajo y el menú se abría donde no se ve.
            const at = triggerRef.current?.getBoundingClientRect();
            if (at && (at.top < 0 || at.bottom > window.innerHeight - 40)) triggerRef.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
            setOpen(true);
        }
    }, [openSignal]);

    if (field === null) {
        // Columna fija (ID, updated_at): sin agregaciones aquí.
        return null;
    }

    const formatted = formatAggregate(field.type === 'formula' ? asDisplayField(field) : field, agg, totalCount, kind);
    // Fórmulas (A1): las fechas se calculan como fechas.
    const dateLike = ['date', 'datetime', 'created_at', 'updated_at'].includes(field.type === 'formula' ? asDisplayField(field).type : field.type);

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <button
                    ref={triggerRef}
                    type="button"
                    className={cn(
                        'imcrm-flex imcrm-w-full imcrm-items-center imcrm-justify-between imcrm-gap-1.5 imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-text-[11px] imcrm-transition-opacity',
                        kind === undefined
                            // Sin kind: invisible por default, aparece on
                            // hover de la fila completa del footer (estilo
                            // ClickUp). Al hover individual del trigger
                            // se opaca a foreground completo.
                            ? 'imcrm-opacity-0 group-hover/footer:imcrm-opacity-60 focus-visible:imcrm-opacity-100 data-[state=open]:imcrm-opacity-100 imcrm-text-muted-foreground hover:imcrm-bg-accent/40 hover:imcrm-text-foreground hover:imcrm-opacity-100'
                            : 'imcrm-text-foreground hover:imcrm-bg-accent/40',
                    )}
                    title={kind ? labelForKind(kind) : __('Elegir cálculo')}
                    aria-label={[field.label, kind ? labelForKind(kind) : __('Calcular'), formatted].filter(Boolean).join(': ')}
                >
                    <span
                        className={cn(
                            'imcrm-truncate',
                            // Resultado calculado (subtotal del grupo /
                            // total): números tabulares + semibold,
                            // estilo ClickUp.
                            formatted !== null && 'imcrm-tabular-nums imcrm-font-semibold',
                        )}
                    >
                        {formatted ?? __('Calcular')}
                    </span>
                    <ChevronDown className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-opacity-60" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="imcrm-min-w-[200px]" align="start">
                <DropdownMenuLabel>{__('Calcular')}</DropdownMenuLabel>

                {/* Categoría: Recuento — siempre disponible */}
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{__('Recuento')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        <DropdownMenuItem onSelect={() => onChange('count')}>
                            {__('Valores del recuento')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onChange('count_unique')}>
                            {__('Contar valores únicos')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onChange('count_empty')}>
                            {__('Recuento vacío')}
                        </DropdownMenuItem>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>

                {/* Categoría: Porcentual — siempre disponible */}
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{__('Porcentual')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        <DropdownMenuItem onSelect={() => onChange('pct_empty')}>
                            {__('Porcentaje vacío')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onChange('pct_filled')}>
                            {__('Porcentaje no vacío')}
                        </DropdownMenuItem>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>

                {/* Categoría: Numéricos — solo number / currency */}
                {/* v0.1.158 — estrellas, avance y horas; v0.1.286 — también
                    calculados y rollups numéricos. */}
                {footerIsNumeric(field) && (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{__('Números')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                            <DropdownMenuItem onSelect={() => onChange('sum')}>
                                {__('Suma')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('avg')}>
                                {__('Promedio')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('min')}>
                                {__('Mínimo')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('max')}>
                                {__('Máximo')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('range')}>
                                {__('Intervalo')}
                            </DropdownMenuItem>
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}

                {/* Categoría: Fechas — date / datetime y las fechas de sistema (v0.1.300) */}
                {dateLike && (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{__('Fechas')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                            <DropdownMenuItem onSelect={() => onChange('date_range')}>
                                {__('Intervalo')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('date_min')}>
                                {__('Fecha más antigua')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onChange('date_max')}>
                                {__('Fecha más reciente')}
                            </DropdownMenuItem>
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}

                {kind !== undefined && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => onChange(undefined)} danger>
                            {__('Quitar cálculo')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/**
 * Formatea el resultado del agregado seleccionado para mostrar en
 * la cell. Devuelve null cuando no hay kind o no hay datos del
 * endpoint todavía (loading) — en ese caso la cell muestra
 * "Calcular".
 */
function formatAggregate(
    field: FieldEntity,
    agg: AggregateBag | undefined,
    totalCount: number,
    kind: AggregateKind | undefined,
): string | null {
    if (kind === undefined) return null;
    if (agg === undefined) return null;

    // Counts (count/count_unique/count_empty) son SIEMPRE enteros; los
    // agregados de VALOR (sum/avg/min/max/range) respetan los decimales
    // configurados del campo (`config.precision`) — avg permite hasta 2
    // extra para no perder la fracción de un promedio de enteros.
    const int = (n: number | null | undefined): string =>
        n === null || n === undefined ? '—' : formatNumber(n, { maxFrac: 0 });
    const num = (n: number | null | undefined, extra = 0): string => {
        if (n === null || n === undefined) return '—';
        // v0.1.291 — minutos (Duración / Tiempo registrado): «12h 30m», no «750».
        if (field.type === 'duration' || field.type === 'time_tracked') return formatDuration(Math.round(n)) || '0m';
        const p = fieldPrecision(field);
        return formatNumber(n, {
            minFrac: field.type === 'currency' ? p : 0,
            maxFrac: Math.max(p, extra),
        });
    };
    const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;

    switch (kind) {
        case 'count':
            return int(agg.count ?? 0);
        case 'count_unique':
            return int(agg.count_unique ?? 0);
        case 'count_empty': {
            // Para text/select/etc el endpoint trae count_empty; para
            // checkbox/number/date lo derivamos de total - count.
            const empty = agg.count_empty ?? Math.max(0, totalCount - (agg.count ?? 0));
            return int(empty);
        }
        case 'pct_empty': {
            if (totalCount === 0) return '0%';
            const empty = agg.count_empty ?? Math.max(0, totalCount - (agg.count ?? 0));
            return pct(empty / totalCount);
        }
        case 'pct_filled': {
            if (totalCount === 0) return '0%';
            return pct((agg.count ?? 0) / totalCount);
        }
        case 'sum':
            return num(agg.sum ?? null);
        case 'avg':
            return num(agg.avg ?? null, 2);
        case 'min':
            return num(typeof agg.min === 'number' ? agg.min : (agg.min === null ? null : Number(agg.min)));
        case 'max':
            return num(typeof agg.max === 'number' ? agg.max : (agg.max === null ? null : Number(agg.max)));
        case 'range': {
            const mn = typeof agg.min === 'number' ? agg.min : (agg.min === null ? null : Number(agg.min));
            const mx = typeof agg.max === 'number' ? agg.max : (agg.max === null ? null : Number(agg.max));
            if (mn === null || mx === null) return '—';
            return num(mx - mn);
        }
        case 'date_min':
            return agg.min ? String(agg.min).slice(0, 10) : '—';
        case 'date_max':
            return agg.max ? String(agg.max).slice(0, 10) : '—';
        case 'date_range': {
            if (! agg.min || ! agg.max) return '—';
            const a = new Date(String(agg.min));
            const b = new Date(String(agg.max));
            const days = Math.round((b.getTime() - a.getTime()) / 86400000);
            return `${days} ${__('días')}`;
        }
    }
}

/** Etiqueta humana del kind para tooltips. */
function labelForKind(kind: AggregateKind): string {
    const map: Record<AggregateKind, string> = {
        count:        __('Valores del recuento'),
        count_unique: __('Contar valores únicos'),
        count_empty:  __('Recuento vacío'),
        pct_empty:    __('Porcentaje vacío'),
        pct_filled:   __('Porcentaje no vacío'),
        sum:          __('Suma'),
        avg:          __('Promedio'),
        min:          __('Mínimo'),
        max:          __('Máximo'),
        range:        __('Intervalo'),
        date_min:     __('Fecha más antigua'),
        date_max:     __('Fecha más reciente'),
        date_range:   __('Intervalo de fechas'),
    };
    return map[kind];
}
