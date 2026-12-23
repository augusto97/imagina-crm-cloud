import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { useFields } from '@/hooks/useFields';
import {
    useDeleteRecurrence,
    useRecurrencesForRecord,
    useUpsertRecurrence,
} from '@/hooks/useRecurrences';
import { moduleEnabled } from '@/lib/cloudFeatures';
import type { GridPickerControl } from '@/lib/gridPicker';
import { calendarDayOf } from '@/lib/calendarDay';
import { focusInPanel } from '@/lib/focusPanel';
import { parseUtcDate } from '@/lib/utcDate';
import { __, sprintf } from '@/lib/i18n';
import { getTenantFormat } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { formatManualDate, manualDatePlaceholder, parseManualDate } from './manualDate';
import type { FieldEntity } from '@/types/field';
import type {
    Recurrence,
    RecurrenceFrequency,
    RecurrenceMonthlyPattern,
    RecurrenceTriggerType,
} from '@/types/recurrence';

interface DateCellEditorProps {
    listId: number;
    /**
     * Opcional: sin recordId (p.ej. el form de CREACIÓN, donde el record
     * aún no existe) el calendario funciona igual pero la sección
     * "Recurrente" se oculta — la recurrencia se persiste por record.
     */
    recordId?: number;
    field: FieldEntity;
    /** Valor actual (`YYYY-MM-DD` o `YYYY-MM-DD HH:MM:SS` / con T). */
    value: string | null;
    onCommit: (next: string | null) => void;
    children: React.ReactNode;
    /**
     * v0.1.294 — En la tabla, el calendario lo abre la tabla (segundo click,
     * Enter, escribir la fecha); el click sólo elige la celda.
     */
    grid?: GridPickerControl;
}

/**
 * Editor de fecha estilo ClickUp: calendario visual + atajos rápidos
 * a la izquierda + sección colapsable de "Recurrente" debajo.
 *
 * El popover entero se abre al click en `children` (el wrapper que
 * muestra el valor actual en la celda). El padre (EditableCell)
 * confirma vía `onCommit` y la recurrencia se persiste por su
 * cuenta (vía hooks de useRecurrences).
 */
const loadCalendar = () => import('./CalendarPicker');
const CalendarPicker = lazy(loadCalendar);
// Se pide cuando la pestaña queda libre, así el primer click en una fecha
// ya lo tiene (y la carga inicial de la tabla no lo paga).
if (typeof window !== 'undefined') {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const warm = () => void loadCalendar().catch(() => undefined);
    if (idle) idle(warm);
    else window.setTimeout(warm, 2000);
}

/**
 * v0.1.259 — el popover (calendario + atajos + recurrencia, con sus hooks)
 * se monta recién en el primer click: una tabla tiene una celda de fecha por
 * fila y columna, y montarlas todas cerradas pesaba al cambiar de vista. El
 * disparador (`children`) se dibuja igual; el click lo arma ya abierto, y
 * después queda montado como siempre.
 */
export function DateCellEditor(props: DateCellEditorProps): JSX.Element {
    const [armed, setArmed] = useState(false);
    if (props.grid) {
        if (props.grid.openToken === null) return <>{props.children}</>;
        return <DateCellEditorPopover key={`${props.grid.openToken}:${props.grid.seed ?? ''}`} {...props} />;
    }
    if (!armed) {
        return <Slot onClick={() => setArmed(true)}>{props.children}</Slot>;
    }
    return <DateCellEditorPopover {...props} />;
}

function DateCellEditorPopover({
    listId,
    recordId,
    field,
    value,
    onCommit,
    children,
    grid,
}: DateCellEditorProps): JSX.Element {
    const [open, setOpenState] = useState(true);
    // En la tabla, cerrarse (elegir, Escape, click afuera) se avisa a la tabla.
    const setOpen = (o: boolean): void => {
        setOpenState(o);
        if (!o) grid?.onClosed();
    };
    // El click que arma el editor desmonta el botón provisorio (el que tenía
    // el foco) y monta éste. Dentro de un diálogo (la ficha del registro, el
    // alta) el FocusScope ve que el foco quedó en <body> y lo lleva al
    // diálogo, y el popover recién abierto lo toma como "foco afuera" y se
    // cierra solo (~150 ms). Devolver el foco al disparador en el mismo
    // commit evita que el foco llegue a perderse.
    const triggerRef = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        // En la tabla el foco va al cuadro de la fecha (se puede escribir
        // directo); fuera de la tabla, al disparador (ver arriba).
        if (grid) return;
        triggerRef.current?.focus({ preventScroll: true });
    }, [grid]);

    const isDateTime = field.type === 'datetime';
    const today = todayFor(isDateTime);
    const parsed = useMemo(() => parseDateValue(value), [value]);
    const [pickedDate, setPickedDate] = useState<Date | undefined>(parsed.date);
    const [pickedTime, setPickedTime] = useState<string>(parsed.time);

    // Sync state when value prop changes (e.g. otro lugar editó la celda).
    useMemo(() => {
        setPickedDate(parsed.date);
        setPickedTime(parsed.time);
    }, [parsed.date?.getTime(), parsed.time]);

    // CRÍTICO — debe ser `useRecurrencesForRecord` (no `useRecurrences`):
    // este componente se renderea en CADA celda de fecha de CADA record
    // visible en TableView/GroupedTableView. `useRecurrencesForRecord`
    // lee del context del `RecurrencesBatchProvider` que ya hace UNA
    // sola query batch para todos los records visibles. Sin esto se
    // disparaban N fetches individuales (uno por record), saturando
    // PHP-FPM y bloqueando el thread principal del frontend con
    // re-renders en cascada. Síntoma: "Cargando vista..." infinito al
    // cambiar de vista, porque el thread no llegaba a procesar el
    // re-render hasta que el componente se desmontaba. Fix en 0.57.10.
    const recurrences = useRecurrencesForRecord(listId, recordId);
    // La UI de recurrencia requiere el módulo cableado Y un record
    // existente (en creación no hay recordId → solo calendario).
    // Los hooks se llaman igual (rules of hooks); solo se gatea el JSX.
    const recurrencesEnabled = moduleEnabled('recurrences') && recordId !== undefined;
    const existingRecurrence = recurrencesEnabled
        ? (recurrences.data ?? []).find((r) => r.date_field_id === field.id)
        : undefined;
    const [recurrenceOpen, setRecurrenceOpen] = useState(existingRecurrence !== undefined);

    const handleSelect = (next: Date | undefined): void => {
        setPickedDate(next);
        if (next === undefined) {
            onCommit(null);
            setOpen(false);
            return;
        }
        const formatted = formatDateValue(next, pickedTime, isDateTime);
        onCommit(formatted);
        if (!isDateTime) {
            // Para `date` cerramos al elegir; para `datetime` el usuario
            // probablemente quiere ajustar la hora también.
            setOpen(false);
        }
    };

    const applyShortcut = (offset: ShortcutOffset): void => {
        const next = computeShortcut(offset, today);
        setPickedDate(next);
        onCommit(formatDateValue(next, pickedTime, isDateTime));
        if (!isDateTime) setOpen(false);
    };

    const setTime = (t: string): void => {
        setPickedTime(t);
        if (pickedDate) {
            onCommit(formatDateValue(pickedDate, t, isDateTime));
        }
    };

    const clear = (): void => {
        setPickedDate(undefined);
        onCommit(null);
        setOpen(false);
    };

    // ── Entrada manual (estilo ClickUp): tipear la fecha y Enter ──
    // v0.1.192 — se muestra y se lee en el formato REGIONAL de la empresa
    // (el mismo que la tabla: `30/07/2026` con dmy); el ISO se acepta
    // siempre. Antes el cuadro decía `2026-07-30` con la celda en
    // `30/07/2026` y no se entendía cuál era el orden.
    const dateFormat = getTenantFormat().date_format;
    const manualFor = (d: Date | undefined): string => (d ? formatManualDate(d, dateFormat) : '');
    // v0.1.294 — lo tecleado en la celda (p. ej. «3») empieza la fecha, y se
    // conserva hasta que se elige otra fecha. Sin "consumir" un ref en el
    // efecto: en desarrollo React corre los efectos dos veces al montar y el
    // segundo pisaba lo tecleado con la fecha actual.
    const seeded = grid?.seed !== null && grid?.seed !== undefined;
    const initialPicked = useRef(pickedDate?.getTime());
    const [manual, setManual] = useState(() => (seeded ? grid!.seed! : manualFor(pickedDate)));
    const [manualError, setManualError] = useState(false);
    useEffect(() => {
        if (seeded && pickedDate?.getTime() === initialPicked.current) return;
        setManual(manualFor(pickedDate));
        setManualError(false);
    }, [pickedDate?.getTime(), dateFormat]);

    const commitManual = (): void => {
        const parsed = parseManualDate(manual, dateFormat);
        if (parsed === undefined) {
            setManualError(manual.trim() !== '');
            if (manual.trim() === '') clear();
            return;
        }
        setManualError(false);
        handleSelect(parsed);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            {grid ? (
                <PopoverAnchor asChild>{children}</PopoverAnchor>
            ) : (
                <PopoverTrigger asChild ref={triggerRef}>{children}</PopoverTrigger>
            )}
            <PopoverContent
                align="start"
                sideOffset={6}
                // `w-auto`: el contenido dicta el ancho — con 445px fijos el
                // calendario desbordaba y la flecha de "mes siguiente"
                // quedaba RECORTADA (navegar hacia adelante era imposible
                // sin scroll horizontal).
                className="imcrm-w-auto imcrm-max-w-[min(560px,calc(100vw-2rem))] imcrm-p-0"
                // v0.1.525 — el foco entra al panel: el calendario toma el del
                // día elegido (o el de hoy) apenas se dibuja, y se recorre con
                // las flechas. En la tabla sigue yendo al cuadro de la fecha.
                onOpenAutoFocus={focusInPanel}
                aria-label={sprintf(__('Elegir fecha: %s'), field.label)}
            >
                {/* En el celular los atajos van arriba en dos columnas: al lado
                    del calendario no entraban y había que correr de costado. */}
                <div className="imcrm-flex imcrm-flex-col sm:imcrm-flex-row">
                    <ShortcutsColumn
                        today={today}
                        onPick={applyShortcut}
                        onClear={clear}
                        hasValue={pickedDate !== undefined}
                    />
                    <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-p-3 sm:imcrm-border-l sm:imcrm-border-t-0">
                        {/* Entrada manual rápida (estilo ClickUp). */}
                        <Input
                            // En la tabla el foco va directo al cuadro (se escribe
                            // la fecha); `autoFocus` lo hace al montar, sin esperar.
                            autoFocus={Boolean(grid)}
                            onFocus={(e) => {
                                if (grid) e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length);
                            }}
                            value={manual}
                            onChange={(e) => {
                                setManual(e.target.value);
                                setManualError(false);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitManual();
                                } else if (e.key === 'ArrowDown') {
                                    // Del cuadro al calendario, como en cualquier selector.
                                    e.preventDefault();
                                    e.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLElement>('.rdp-day_button[tabindex="0"]')?.focus();
                                }
                            }}
                            onBlur={() => {
                                if (manual.trim() !== '' && manual !== manualFor(pickedDate)) {
                                    commitManual();
                                }
                            }}
                            placeholder={manualDatePlaceholder(dateFormat)}
                            data-testid="imcrm-date-manual-input"
                            aria-label={__('Escribir fecha')}
                            className={cn(
                                'imcrm-h-8 imcrm-text-sm',
                                manualError && 'imcrm-border-destructive focus-visible:imcrm-ring-destructive',
                            )}
                        />
                        <Suspense fallback={<div className="imcrm-h-[296px] imcrm-w-[252px]" aria-hidden />}>
                        <CalendarPicker
                            mode="single"
                            // `required`: Enter sobre el día ya elegido lo confirma;
                            // antes BORRABA la fecha. Para vaciarla está «Limpiar fecha».
                            required
                            autoFocus={!grid}
                            today={today}
                            selected={pickedDate}
                            onSelect={handleSelect}
                            // El calendario abre en el MES de la fecha del
                            // registro (antes: el mes de hoy — con 30/07 en la
                            // celda se veía "September 2026", justo la captura
                            // del usuario).
                            defaultMonth={pickedDate ?? today}
                            modifiers={{
                                recurrence: existingRecurrence
                                    ? computeUpcomingOccurrences(
                                        pickedDate,
                                        existingRecurrence,
                                        // Cantidad proporcional a la frecuencia para
                                        // cubrir un horizonte de 10 años (las marcas
                                        // siguen apareciendo aunque el user navegue
                                        // hacia adelante varios años).
                                        previewCountFor(existingRecurrence),
                                    )
                                    : [],
                            }}
                            modifiersClassNames={{
                                recurrence: 'imcrm-rdp-recurrence',
                            }}
                            className="imcrm-rdp-imagina"
                        />
                        </Suspense>

                        {isDateTime && (
                            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                                <Label className="imcrm-text-xs imcrm-text-muted-foreground">
                                    {__('Hora')}
                                </Label>
                                <Input
                                    type="time"
                                    aria-label={__('Hora')}
                                    value={pickedTime}
                                    onChange={(e) => setTime(e.target.value)}
                                    className="imcrm-h-8 imcrm-w-32"
                                />
                            </div>
                        )}
                    </div>
                </div>

                {/* Recurrente: sección colapsable bajo el calendario.
                    Por defecto cerrada (a menos que ya haya una
                    recurrencia configurada — entonces abierta). */}
                {recurrencesEnabled && (
                <div className="imcrm-border-t imcrm-border-border">
                    <button
                        type="button"
                        onClick={() => setRecurrenceOpen((o) => !o)}
                        className={cn(
                            'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-px-4 imcrm-py-2.5 imcrm-text-sm',
                            'hover:imcrm-bg-accent/40',
                            existingRecurrence !== undefined && 'imcrm-text-success',
                        )}
                    >
                        {recurrenceOpen ? (
                            <ChevronDown className="imcrm-h-3.5 imcrm-w-3.5" />
                        ) : (
                            <ChevronRight className="imcrm-h-3.5 imcrm-w-3.5" />
                        )}
                        <RefreshCw className="imcrm-h-3.5 imcrm-w-3.5" />
                        <span className="imcrm-font-medium">
                            {existingRecurrence !== undefined
                                ? recurrenceSummary(existingRecurrence)
                                : __('Hacer recurrente')}
                        </span>
                    </button>
                    {recurrenceOpen && (
                        <RecurrencePanel
                            listId={listId}
                            recordId={recordId}
                            field={field}
                            existing={existingRecurrence ?? null}
                            seedDate={pickedDate}
                            onClose={() => setRecurrenceOpen(false)}
                        />
                    )}
                </div>
                )}
            </PopoverContent>
        </Popover>
    );
}

// ─────────────────────────────────────────────────────────────────────
// Atajos rápidos (columna izquierda del picker)
// ─────────────────────────────────────────────────────────────────────

type ShortcutOffset =
    | 'today'
    | 'tomorrow'
    | 'this_weekend'
    | 'next_week'
    | 'next_weekend'
    | 'two_weeks'
    | 'four_weeks';

interface ShortcutDef {
    id: ShortcutOffset;
    label: string;
    /** Sub-label gris a la derecha (ej. "mar." / "10:52 pm"). */
    hint: (today: Date) => string;
}

const SHORTCUTS: ShortcutDef[] = [
    { id: 'today', label: __('Hoy'), hint: (t) => weekdayShort(t) },
    { id: 'tomorrow', label: __('Mañana'), hint: (t) => weekdayShort(addDays(t, 1)) },
    { id: 'this_weekend', label: __('Este fin de semana'), hint: (t) => weekdayShort(nextWeekday(t, 6)) },
    { id: 'next_week', label: __('Próxima semana'), hint: (t) => weekdayShort(nextMonday(t)) },
    { id: 'next_weekend', label: __('Próximo fin de semana'), hint: (t) => dayShort(nextWeekday(t, 6, 7)) },
    { id: 'two_weeks', label: __('2 semanas'), hint: (t) => dayShort(addDays(t, 14)) },
    { id: 'four_weeks', label: __('4 semanas'), hint: (t) => dayShort(addDays(t, 28)) },
];

function ShortcutsColumn({
    today,
    onPick,
    onClear,
    hasValue,
}: {
    today: Date;
    onPick: (id: ShortcutOffset) => void;
    onClear: () => void;
    hasValue: boolean;
}): JSX.Element {
    return (
        <div className="imcrm-grid imcrm-shrink-0 imcrm-grid-cols-2 imcrm-gap-0.5 imcrm-p-2 sm:imcrm-flex sm:imcrm-w-48 sm:imcrm-flex-col">
            {SHORTCUTS.map((s) => (
                <button
                    key={s.id}
                    type="button"
                    onClick={() => onPick(s.id)}
                    className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1.5 imcrm-text-left imcrm-text-xs hover:imcrm-bg-accent"
                >
                    <span className="imcrm-truncate">{s.label}</span>
                    <span className="imcrm-shrink-0 imcrm-text-[10px] imcrm-text-muted-foreground">
                        {s.hint(today)}
                    </span>
                </button>
            ))}
            {hasValue && (
                <button
                    type="button"
                    onClick={onClear}
                    className="imcrm-mt-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1.5 imcrm-text-left imcrm-text-xs imcrm-text-destructive hover:imcrm-bg-destructive/10"
                >
                    {__('Limpiar fecha')}
                </button>
            )}
        </div>
    );
}

/**
 * v0.1.525 — «Hoy» en un campo de fecha es el día de la EMPRESA (como en los
 * filtros y los vencimientos); en uno de fecha y hora, el del reloj de quien
 * mira, que es en el que se muestra la hora.
 */
function todayFor(isDateTime: boolean): Date {
    const day = isDateTime ? null : calendarDayOf(new Date());
    return day === null ? new Date() : new Date(`${day}T00:00:00`);
}

function computeShortcut(id: ShortcutOffset, now: Date): Date {
    switch (id) {
        case 'today':
            return now;
        case 'tomorrow':
            return addDays(now, 1);
        case 'this_weekend':
            return nextWeekday(now, 6); // próximo sábado (incluye hoy si es sábado)
        case 'next_week':
            return nextMonday(now);
        case 'next_weekend':
            return nextWeekday(now, 6, 7); // sábado de la semana QUE VIENE
        case 'two_weeks':
            return addDays(now, 14);
        case 'four_weeks':
            return addDays(now, 28);
    }
}

function addDays(d: Date, n: number): Date {
    const out = new Date(d);
    out.setDate(out.getDate() + n);
    return out;
}

/**
 * Devuelve el siguiente día de la semana especificado (0=dom..6=sáb)
 * a partir de hoy + `minOffset` días. minOffset=7 fuerza "la próxima
 * semana" (no esta).
 */
function nextWeekday(now: Date, target: number, minOffset = 0): Date {
    const start = addDays(now, minOffset);
    const cur = start.getDay();
    const diff = (target - cur + 7) % 7;
    return addDays(start, diff === 0 && minOffset === 0 ? 0 : (diff === 0 ? 7 : diff));
}

function nextMonday(now: Date): Date {
    return nextWeekday(now, 1, 0); // lunes desde hoy
}

// Siempre en español (la app lo es), no en el locale del navegador.
function weekdayShort(d: Date): string {
    return d.toLocaleDateString('es', { weekday: 'short' });
}

function dayShort(d: Date): string {
    return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

// ─────────────────────────────────────────────────────────────────────
// Recurrencia inline (panel)
// ─────────────────────────────────────────────────────────────────────

interface RecurrencePanelProps {
    listId: number;
    recordId: number;
    field: FieldEntity;
    existing: Recurrence | null;
    /** Fecha base para calcular "Repetir N veces" → end_date. */
    seedDate: Date | undefined;
    /** Llamado tras guardar/eliminar para que el caller pueda colapsar. */
    onClose?: () => void;
}

function RecurrencePanel({
    listId,
    recordId,
    field,
    existing,
    seedDate,
    onClose,
}: RecurrencePanelProps): JSX.Element {
    const fields = useFields(listId);
    const confirm = useConfirm();
    const upsert = useUpsertRecurrence(listId, recordId);
    const remove = useDeleteRecurrence(listId, recordId);

    const [frequency, setFrequency] = useState<RecurrenceFrequency>(
        existing?.frequency ?? 'monthly',
    );
    const [interval, setIntervalN] = useState<number>(existing?.interval_n ?? 1);
    const [monthlyPattern, setMonthlyPattern] = useState<RecurrenceMonthlyPattern>(
        existing?.monthly_pattern ?? 'same_day',
    );
    const [triggerType, setTriggerType] = useState<RecurrenceTriggerType>(
        existing?.trigger_type ?? 'schedule',
    );
    const [triggerStatusFieldId, setTriggerStatusFieldId] = useState<number>(
        existing?.trigger_status_field_id ?? 0,
    );
    const [triggerStatusValue, setTriggerStatusValue] = useState<string>(
        existing?.trigger_status_value ?? '',
    );
    // Acción "clone" / "update" como checkbox: marcar = clonar; desmarcar
    // = actualizar (default). Sigue el modelo ClickUp donde "Crear nueva
    // tarea" es opt-in.
    const [createNewTask, setCreateNewTask] = useState<boolean>(
        existing?.action_type === 'clone',
    );
    const [updateStatusEnabled, setUpdateStatusEnabled] = useState<boolean>(
        existing?.update_status_field_id != null,
    );
    const [updateStatusFieldId, setUpdateStatusFieldId] = useState<number>(
        existing?.update_status_field_id ?? 0,
    );
    const [updateStatusValue, setUpdateStatusValue] = useState<string>(
        existing?.update_status_value ?? '',
    );
    // "Repetir indefinidamente" (default true). Cuando se desmarca,
    // mostramos input de "Repetir N veces".
    const [indefinite, setIndefinite] = useState<boolean>(
        existing?.repeat_until == null,
    );
    const [repeatCount, setRepeatCount] = useState<number>(1);
    const [error, setError] = useState<string | null>(null);

    const statusFields = (fields.data ?? []).filter(
        (f) => f.type === 'select' || f.type === 'checkbox',
    );

    /**
     * Convierte "Repetir N veces" → fecha final calculada desde la
     * fecha base + N × frecuencia. Brittle pero matchea ClickUp UX.
     */
    const computeRepeatUntil = (): string | null => {
        if (indefinite) return null;
        if (!seedDate) return null;
        const out = new Date(seedDate);
        const n = Math.max(1, repeatCount);
        switch (frequency) {
            case 'daily':
            case 'days_after':
                out.setDate(out.getDate() + n * interval);
                break;
            case 'weekly':
                out.setDate(out.getDate() + n * interval * 7);
                break;
            case 'monthly':
                out.setMonth(out.getMonth() + n * interval);
                break;
            case 'yearly':
                out.setFullYear(out.getFullYear() + n * interval);
                break;
        }
        const y = out.getFullYear();
        const m = String(out.getMonth() + 1).padStart(2, '0');
        const d = String(out.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    const handleSave = async (): Promise<void> => {
        setError(null);
        try {
            await upsert.mutateAsync({
                date_field_id: field.id,
                frequency,
                // Interval solo aplica al modo `days_after`. Para
                // diaria/semanal/mensual/anual lo forzamos a 1 — coincide
                // con la UX simple ("Mensual" = cada mes).
                interval_n: frequency === 'days_after' ? interval : 1,
                monthly_pattern: frequency === 'monthly' ? monthlyPattern : null,
                trigger_type: triggerType,
                trigger_status_field_id:
                    triggerType === 'status_change' ? triggerStatusFieldId : null,
                trigger_status_value:
                    triggerType === 'status_change' ? triggerStatusValue : null,
                action_type: createNewTask ? 'clone' : 'update',
                update_status_field_id: updateStatusEnabled ? updateStatusFieldId : null,
                update_status_value: updateStatusEnabled ? updateStatusValue : null,
                repeat_until: computeRepeatUntil(),
            });
            onClose?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : __('Error'));
        }
    };

    const handleDelete = async (): Promise<void> => {
        if (existing === null) return;
        const ok = await confirm({
            title: __('Quitar recurrencia'),
            description: __('La celda dejará de repetirse automáticamente.'),
            destructive: true,
            confirmLabel: __('Quitar'),
        });
        if (!ok) return;
        try {
            await remove.mutateAsync(existing.id);
            onClose?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : __('Error'));
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-bg-canvas imcrm-p-3">
            {/* Frecuencia. El input de "interval" solo aparece para
                `days_after` (donde N es obligatorio). Para diaria/
                semanal/mensual/anual asumimos N=1 — coincide con la
                UX simple de ClickUp ("Mensual" significa "cada mes"
                sin pedir un número). */}
            <Select
                value={frequency}
                onChange={(e) => {
                    const next = e.target.value as RecurrenceFrequency;
                    setFrequency(next);
                    // `days_after` solo tiene sentido con trigger
                    // `status_change` ("tras la finalización"). Al
                    // elegirlo forzamos el trigger; al salir, lo
                    // dejamos como estaba.
                    if (next === 'days_after') {
                        setTriggerType('status_change');
                    }
                }}
                aria-label={__('Frecuencia')}
                className="imcrm-h-8"
            >
                <option value="daily">{__('Diariamente')}</option>
                <option value="weekly">{__('Semanal')}</option>
                <option value="monthly">{__('Mensual')}</option>
                <option value="yearly">{__('Anual')}</option>
                <option value="days_after">{__('Días después de…')}</option>
            </Select>

            {frequency === 'days_after' && (
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Input
                        type="number"
                        min={1}
                        value={interval}
                        onChange={(e) => setIntervalN(Math.max(1, Number(e.target.value) || 1))}
                        aria-label={__('Días tras la finalización')}
                        className="imcrm-h-8 imcrm-w-20"
                    />
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {interval === 1
                            ? __('día tras la finalización')
                            : __('días tras la finalización')}
                    </span>
                </div>
            )}

            {frequency === 'monthly' && (
                <Select
                    value={monthlyPattern}
                    onChange={(e) =>
                        setMonthlyPattern(e.target.value as RecurrenceMonthlyPattern)
                    }
                    aria-label={__('Patrón mensual')}
                    className="imcrm-h-8"
                >
                    <option value="same_day">{__('El mismo día de cada mes')}</option>
                    <option value="weekday">{__('El mismo día de la semana')}</option>
                    <option value="first_day">{__('Primer día del mes')}</option>
                    <option value="last_day">{__('Último día del mes')}</option>
                </Select>
            )}

            <Select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as RecurrenceTriggerType)}
                aria-label={__('Cuándo rueda')}
                className="imcrm-h-8"
            >
                <option value="schedule">{__('Según un cronograma')}</option>
                <option value="status_change">{__('Cuando cambia el estado')}</option>
            </Select>

            {triggerType === 'status_change' && (
                <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                    <Select
                        value={triggerStatusFieldId}
                        onChange={(e) => setTriggerStatusFieldId(Number(e.target.value))}
                        className="imcrm-h-8"
                    >
                        <option value={0}>{__('— Campo de estado —')}</option>
                        {statusFields.map((f) => (
                            <option key={f.id} value={f.id}>
                                {f.label}
                            </option>
                        ))}
                    </Select>
                    {triggerStatusFieldId > 0 && (
                        <Select
                            value={triggerStatusValue}
                            onChange={(e) => setTriggerStatusValue(e.target.value)}
                            className="imcrm-h-8"
                        >
                            <option value="">{__('— Valor objetivo —')}</option>
                            {statusOptions(fields.data, triggerStatusFieldId).map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </Select>
                    )}
                </div>
            )}

            <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
                <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <input
                        type="checkbox"
                        checked={createNewTask}
                        onChange={(e) => setCreateNewTask(e.target.checked)}
                    />
                    {__('Crear nueva tarea')}
                </label>

                <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <input
                        type="checkbox"
                        checked={indefinite}
                        onChange={(e) => setIndefinite(e.target.checked)}
                    />
                    {__('Repetir indefinidamente')}
                </label>

                <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <input
                        type="checkbox"
                        checked={updateStatusEnabled}
                        onChange={(e) => setUpdateStatusEnabled(e.target.checked)}
                    />
                    {__('Actualizar estado a:')}
                </label>
                {updateStatusEnabled && (
                    <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2 imcrm-pl-6">
                        <Select
                            value={updateStatusFieldId}
                            onChange={(e) => setUpdateStatusFieldId(Number(e.target.value))}
                            className="imcrm-h-8"
                        >
                            <option value={0}>{__('— Campo —')}</option>
                            {statusFields.map((f) => (
                                <option key={f.id} value={f.id}>
                                    {f.label}
                                </option>
                            ))}
                        </Select>
                        {updateStatusFieldId > 0 && (
                            <Select
                                value={updateStatusValue}
                                onChange={(e) => setUpdateStatusValue(e.target.value)}
                                className="imcrm-h-8"
                            >
                                <option value="">{__('— Valor —')}</option>
                                {statusOptions(fields.data, updateStatusFieldId).map((o) => (
                                    <option key={o.value} value={o.value}>
                                        {o.label}
                                    </option>
                                ))}
                            </Select>
                        )}
                    </div>
                )}
            </div>

            {!indefinite && (
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <Label className="imcrm-text-xs">{__('Repetir')}</Label>
                    <Input
                        type="number"
                        min={1}
                        value={repeatCount}
                        onChange={(e) =>
                            setRepeatCount(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="imcrm-h-8 imcrm-w-20"
                    />
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('veces')}
                    </span>
                </div>
            )}

            {error !== null && (
                <p className="imcrm-rounded imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-px-2 imcrm-py-1.5 imcrm-text-xs imcrm-text-destructive">
                    {error}
                </p>
            )}

            <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
                {existing !== null ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDelete()}
                        className="imcrm-text-destructive hover:imcrm-bg-destructive/10"
                    >
                        {__('No repetir')}
                    </Button>
                ) : (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onClose?.()}
                        className="imcrm-text-muted-foreground"
                    >
                        {__('Cancelar')}
                    </Button>
                )}
                <Button
                    size="sm"
                    onClick={() => void handleSave()}
                    disabled={upsert.isPending}
                >
                    {upsert.isPending ? __('Guardando…') : __('Guardar')}
                </Button>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

interface ParsedDateValue {
    date: Date | undefined;
    /** "HH:mm" para datetime, "" para date. */
    time: string;
}

// `toIsoDay` / `parseManualDate` viven en ./manualDate (v0.1.192, con tests).

function parseDateValue(value: string | null): ParsedDateValue {
    if (value === null || value === '') return { date: undefined, time: '' };
    // v0.1.252 — un datetime guardado es un INSTANTE con zona (`…Z`): se
    // muestra en la hora local de quien mira, no en la de UTC.
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) {
        const inst = parseUtcDate(value);
        if (!Number.isNaN(inst.getTime())) {
            const hh = String(inst.getHours()).padStart(2, '0');
            const mm = String(inst.getMinutes()).padStart(2, '0');
            return {
                date: new Date(inst.getFullYear(), inst.getMonth(), inst.getDate()),
                time: `${hh}:${mm}`,
            };
        }
    }
    // Acepta "YYYY-MM-DD", "YYYY-MM-DD HH:mm:ss", "YYYY-MM-DDTHH:mm".
    const norm = value.replace('T', ' ');
    const [datePart, timePart] = norm.split(' ');
    if (!datePart) return { date: undefined, time: '' };
    const [y, m, d] = datePart.split('-').map(Number);
    if (!y || !m || !d) return { date: undefined, time: '' };
    const date = new Date(y, m - 1, d);
    const time = timePart ? timePart.slice(0, 5) : '';
    return { date, time };
}

/**
 * v0.1.252 — Un `date` viaja como `YYYY-MM-DD`; un `datetime`, como el
 * INSTANTE en UTC (`toISOString`, con `Z`). Antes mandaba la hora local sin
 * zona (`2026-10-20T09:30`) y el backend —que exige zona— la rechazaba: los
 * campos «Fecha y hora» no se podían guardar desde ninguna pantalla. Sin
 * hora elegida, toma las 00:00 locales.
 */
export function formatDateValue(date: Date, time: string | null, isDateTime = false): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    if (!isDateTime) return `${y}-${m}-${d}`;
    const [hh, mm] = (time && /^\d{1,2}:\d{2}/.test(time) ? time : '00:00').split(':').map(Number);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hh ?? 0, mm ?? 0).toISOString();
}

function statusOptions(
    allFields: FieldEntity[] | undefined,
    fieldId: number,
): Array<{ value: string; label: string }> {
    if (!allFields || fieldId <= 0) return [];
    const f = allFields.find((x) => x.id === fieldId);
    if (!f) return [];
    if (f.type === 'checkbox') {
        return [
            { value: '1', label: __('Marcado') },
            { value: '0', label: __('No marcado') },
        ];
    }
    const options = (f.config as { options?: Array<{ value: string; label?: string }> })
        .options;
    if (!Array.isArray(options)) return [];
    return options.map((o) => ({
        value: String(o.value),
        label: o.label ?? String(o.value),
    }));
}

/**
 * Resumen de la recurrencia — texto de una línea para mostrar en el
 * toggle "Hacer recurrente".
 */
function recurrenceSummary(rec: Recurrence): string {
    const freq = freqLabel(rec.frequency, rec.interval_n);
    if (rec.trigger_type === 'status_change') {
        return `${freq} · ${__('al cambiar estado')}`;
    }
    return `${freq} · ${__('según fecha')}`;
}

function freqLabel(freq: RecurrenceFrequency, interval: number): string {
    if (interval === 1) {
        switch (freq) {
            case 'daily': return __('Cada día');
            case 'weekly': return __('Cada semana');
            case 'monthly': return __('Cada mes');
            case 'yearly': return __('Cada año');
            case 'days_after': return __('Cada día');
        }
    }
    switch (freq) {
        case 'daily':
        case 'days_after':
            return `${__('Cada')} ${interval} ${__('días')}`;
        case 'weekly':
            return `${__('Cada')} ${interval} ${__('semanas')}`;
        case 'monthly':
            return `${__('Cada')} ${interval} ${__('meses')}`;
        case 'yearly':
            return `${__('Cada')} ${interval} ${__('años')}`;
    }
}

/**
 * Cuántas ocurrencias precomputar como preview en el calendario,
 * proporcional a la frecuencia. Cubre ~10 años hacia adelante, así
 * el user puede navegar varios años sin perder las marcas:
 *  - daily   → 365·10 = 3650
 *  - weekly  → 52·10  = 520
 *  - monthly → 12·10  = 120
 *  - yearly  → 10
 *
 * El cálculo es local y barato (un loop de aritmética de fechas);
 * 3650 puntos por celda no impactan el render.
 */
function previewCountFor(rec: Recurrence): number {
    const horizonYears = 10;
    switch (rec.frequency) {
        case 'daily':   return 365 * horizonYears;
        case 'weekly':  return 52 * horizonYears;
        case 'monthly': return 12 * horizonYears;
        case 'yearly':  return horizonYears;
        default:        return 60; // days_after / fallback
    }
}

/**
 * Aproximación rápida de las próximas N ocurrencias para resaltar en
 * el calendario. Es una preview visual — el cálculo "real" lo hace el
 * `DateRoller` del backend al disparar. Aquí replicamos los casos
 * básicos (daily/weekly/monthly same_day) — si no calza con el patrón
 * elegido, devolvemos array vacío (mejor no resaltar nada que mentir).
 */
function computeUpcomingOccurrences(
    seed: Date | undefined,
    rec: Recurrence,
    count: number,
): Date[] {
    if (!seed) return [];
    const out: Date[] = [];
    let cur = new Date(seed);
    for (let i = 0; i < count; i++) {
        const next = advance(cur, rec);
        if (next === null) return out;
        out.push(next);
        cur = next;
    }
    return out;
}

function advance(d: Date, rec: Recurrence): Date | null {
    const next = new Date(d);
    switch (rec.frequency) {
        case 'daily':
            next.setDate(next.getDate() + rec.interval_n);
            return next;
        case 'days_after':
            // No previewable: el seed real depende de cuándo dispara
            // el trigger ("now() + N días"), no de la fecha actual.
            return null;
        case 'weekly':
            next.setDate(next.getDate() + rec.interval_n * 7);
            return next;
        case 'monthly':
            if (rec.monthly_pattern && rec.monthly_pattern !== 'same_day') return null;
            next.setMonth(next.getMonth() + rec.interval_n);
            return next;
        case 'yearly':
            next.setFullYear(next.getFullYear() + rec.interval_n);
            return next;
    }
}
