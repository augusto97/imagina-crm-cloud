import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { optionStatusGroup, type StatusGroup } from '@imagina-base/shared';
import { ArrowDown, ArrowUp, Loader2, MoreHorizontal, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ColorPicker } from '@/components/ui/color-picker';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useFields } from '@/hooks/useFields';
import { api } from '@/lib/api';
import {
    MAX_OPTION_LENGTH,
    isBlankDraft,
    newOptionRow,
    optionValueFor,
    pasteOptions,
    readOptionRows,
    renameOption,
    writeOptionRows,
    type OptionRow,
} from '@/lib/fieldOptions';
import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

const GROUP_LABEL: Record<StatusGroup, string> = { open: 'Abierto', done: 'Hecho', closed: 'Cerrado' };

interface OptionsEditorProps {
    type: 'select' | 'multi_select';
    config: Record<string, unknown>;
    onChange: (next: Record<string, unknown>) => void;
    listId?: number;
    /** El campo que se edita (sin él, se está creando). */
    currentFieldId?: number;
}

/**
 * Las opciones de una selección (v0.1.525: antes, cinco columnas en un panel de
 * 340 px dejaban 52 para la etiqueta).
 *
 * Una fila = color, etiqueta y un menú; el valor interno se ve sólo si se pide.
 * Se arma sin soltar el teclado: Enter agrega la siguiente, Retroceso en una
 * vacía la quita, Alt + ↑/↓ la mueve y pegar varias líneas crea una por línea.
 */
export function OptionsEditor({ type, config, onChange, listId, currentFieldId }: OptionsEditorProps): JSX.Element {
    const options = useMemo(() => readOptionRows(config), [config]);
    const confirm = useConfirm();
    const listRef = useRef<HTMLUListElement | null>(null);
    const addRef = useRef<HTMLButtonElement | null>(null);
    const [showValues, setShowValues] = useState(false);
    /** Valor interno de la opción de la que se están contando los registros. */
    const [counting, setCounting] = useState<string | null>(null);
    const valuesHelpId = useId();

    // Quitar una opción espera al servidor: se aplica sobre lo que haya
    // entonces, no sobre lo que había al hacer click.
    const latest = useRef(config);
    latest.current = config;

    const stored = useFields(currentFieldId === undefined ? undefined : listId).data?.find((f) => f.id === currentFieldId);
    const converting = stored !== undefined && stored.type !== type;

    // v0.1.502 (A17) — «Es el estado de la lista»: cada opción dice si está
    // abierta, hecha o cerrada. Lo usan Mi trabajo, los vencidos, el ✓ de la
    // ficha y el aviso al cerrar (antes se adivinaba por la etiqueta).
    const isStatus = type === 'select' && options.some((o) => o.group !== null);

    const setOptions = (next: readonly OptionRow[]): void => onChange({ ...latest.current, options: writeOptionRows(next) });
    const patch = (index: number, change: Partial<OptionRow>): void =>
        setOptions(options.map((o, i) => (i === index ? { ...o, ...change } : o)));
    const setStatus = (on: boolean): void =>
        setOptions(options.map((o) => ({ ...o, group: on ? optionStatusGroup({ value: o.value, label: o.label }) : null })));

    // Tras agregar, quitar o mover, el foco va a la fila que toca (`-1` = «Añadir opción»).
    const focusNext = useRef<number | null>(null);
    useEffect(() => {
        const target = focusNext.current;
        if (target === null) return;
        focusNext.current = null;
        const input = listRef.current?.querySelector<HTMLInputElement>(`[data-option="${target}"]`);
        if (!input) {
            addRef.current?.focus();
            return;
        }
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    }, [options]);

    const addAfter = (index: number): void => {
        // Ya hay una vacía esperando ahí: se usa ésa.
        const next = options[index + 1];
        const list = listRef.current;
        if (next && isBlankDraft(next) && list) {
            list.querySelector<HTMLInputElement>(`[data-option="${index + 1}"]`)?.focus();
            return;
        }
        focusNext.current = index + 1;
        setOptions([...options.slice(0, index + 1), newOptionRow(isStatus), ...options.slice(index + 1)]);
    };

    const move = (index: number, by: -1 | 1): void => {
        const to = index + by;
        if (to < 0 || to >= options.length) return;
        const next = [...options];
        const [row] = next.splice(index, 1);
        next.splice(to, 0, row!);
        focusNext.current = to;
        setOptions(next);
    };

    const dropDraft = (index: number): void => {
        focusNext.current = index > 0 ? index - 1 : options.length > 1 ? 0 : -1;
        setOptions(options.filter((_, i) => i !== index));
    };

    const remove = async (index: number): Promise<void> => {
        const row = options[index]!;
        // Una nueva no la usa ningún registro; en una conversión, tampoco.
        if (row.draft || currentFieldId === undefined || listId === undefined || converting) {
            dropDraft(index);
            return;
        }
        setCounting(row.value);
        const used = await countRecordsWithOption(listId, currentFieldId, type, row.value).catch(() => null);
        setCounting(null);
        if (used !== 0) {
            const name = row.label.trim() || row.value;
            const ok = await confirm({
                title: sprintf(__('¿Quitar la opción «%s»?'), name),
                description:
                    used === null
                        ? __('No se pudo contar cuántos registros la usan. Los que la tengan conservan ese dato, pero ya no será una opción de la lista: habrá que elegirles otra. Si sólo quieres cambiarle el nombre, edita su texto.')
                        : sprintf(
                              _n(
                                  '%s registro la usa. Conserva ese dato, pero ya no será una opción de la lista: habrá que elegirle otra. Si sólo quieres cambiarle el nombre, edita su texto.',
                                  '%s registros la usan. Conservan ese dato, pero ya no será una opción de la lista: habrá que elegirles otra. Si sólo quieres cambiarle el nombre, edita su texto.',
                                  used,
                              ),
                              formatNumber(used),
                          ),
                confirmLabel: __('Quitar opción'),
                destructive: true,
            });
            if (!ok) return;
        }
        focusNext.current = Math.max(0, index - 1);
        setOptions(readOptionRows(latest.current).filter((o) => o.draft || o.value !== row.value));
    };

    const onLabelKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number): void => {
        const row = options[index]!;
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            // Enter guardaba el campo a medio armar.
            e.preventDefault();
            if (row.label.trim() !== '') addAfter(index);
        } else if (e.key === 'Backspace' && row.draft && row.label === '') {
            e.preventDefault();
            dropDraft(index);
        } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            move(index, e.key === 'ArrowUp' ? -1 : 1);
        }
    };

    const onLabelPaste = (e: React.ClipboardEvent<HTMLInputElement>, index: number): void => {
        const pasted = pasteOptions(options, index, e.clipboardData.getData('text/plain'), isStatus);
        if (pasted === null) return;
        e.preventDefault();
        focusNext.current = pasted.focus;
        setOptions(pasted.rows);
    };

    const twoLines = isStatus || showValues;

    return (
        <fieldset className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-3 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3 imcrm-shadow-imcrm-sm">
            <legend className="imcrm-px-1.5 imcrm-text-[10px] imcrm-font-bold imcrm-uppercase imcrm-tracking-[0.08em] imcrm-text-muted-foreground">
                {__('Opciones')}
            </legend>
            <p className="imcrm-text-[12px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                {__('Escribe una opción y presiona Enter para agregar la siguiente. También puedes pegar una lista, una por línea.')}
            </p>
            {type === 'select' ? (
                <label className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-[12px]" data-tour="field-status-groups">
                    <input
                        type="checkbox"
                        className="imcrm-mt-0.5"
                        checked={isStatus}
                        onChange={(e) => setStatus(e.target.checked)}
                        data-testid="field-status-groups"
                    />
                    <span>
                        <span className="imcrm-font-medium">{__('Es el estado de la lista')}</span>
                        <span className="imcrm-block imcrm-text-muted-foreground">
                            {__('Cada opción dice si el registro sigue abierto, quedó hecho o se cerró. Así Mi trabajo, los vencidos, el ✓ de la ficha y el aviso al cerrar saben cuándo algo está terminado.')}
                        </span>
                    </span>
                </label>
            ) : null}

            {options.length === 0 ? (
                converting ? (
                    <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-muted/40 imcrm-px-3 imcrm-py-3 imcrm-text-[12px] imcrm-text-muted-foreground">
                        {__('Si no agregas ninguna, se crean solas con los valores que ya tienen los registros.')}
                    </div>
                ) : (
                    <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-warning/40 imcrm-bg-warning/5 imcrm-px-3 imcrm-py-3 imcrm-text-[12px] imcrm-text-warning">
                        {__('Agrega al menos una opción para que el campo se pueda usar.')}
                    </div>
                )
            ) : (
                <ul ref={listRef} className={cn('imcrm-flex imcrm-flex-col', twoLines ? 'imcrm-gap-3' : 'imcrm-gap-2')}>
                    {options.map((opt, i) => {
                        const nameless = !opt.draft && opt.label.trim() === '';
                        return (
                            <li key={i} className="imcrm-grid imcrm-grid-cols-[auto_minmax(0,1fr)_auto] imcrm-items-center imcrm-gap-x-1.5 imcrm-gap-y-1.5">
                                <ColorPicker
                                    value={opt.color}
                                    onChange={(color) => patch(i, { color })}
                                    label={sprintf(__('Color de la opción %s'), opt.label.trim() || String(i + 1))}
                                    className="imcrm-h-10 imcrm-w-10 md:imcrm-h-9 md:imcrm-w-9"
                                />
                                <Input
                                    data-option={i}
                                    value={opt.label}
                                    onChange={(e) => setOptions(renameOption(options, i, e.target.value))}
                                    onKeyDown={(e) => onLabelKeyDown(e, i)}
                                    onPaste={(e) => onLabelPaste(e, i)}
                                    placeholder={__('Nombre de la opción')}
                                    aria-label={sprintf(__('Opción %d'), i + 1)}
                                    aria-invalid={nameless || undefined}
                                    maxLength={MAX_OPTION_LENGTH}
                                    enterKeyHint="next"
                                    autoComplete="off"
                                    className={cn('imcrm-h-10 md:imcrm-h-9', nameless && 'imcrm-border-destructive')}
                                />
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="imcrm-h-10 imcrm-w-10 md:imcrm-h-9 md:imcrm-w-8"
                                            disabled={counting !== null && counting === opt.value}
                                            aria-label={sprintf(__('Mover o quitar la opción %s'), opt.label.trim() || String(i + 1))}
                                            title={__('Mover o quitar')}
                                        >
                                            {counting !== null && counting === opt.value ? (
                                                <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />
                                            ) : (
                                                <MoreHorizontal className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            )}
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent>
                                        {/* v0.1.107 — el orden de las opciones ES el de los
                                          * menús, los chips y el kanban. */}
                                        <DropdownMenuItem disabled={i === 0} onSelect={() => move(i, -1)} className="imcrm-min-h-10 md:imcrm-min-h-0">
                                            <ArrowUp className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            <span className="imcrm-flex-1">{__('Subir')}</span>
                                            <Shortcut>Alt ↑</Shortcut>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={i === options.length - 1} onSelect={() => move(i, 1)} className="imcrm-min-h-10 md:imcrm-min-h-0">
                                            <ArrowDown className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            <span className="imcrm-flex-1">{__('Bajar')}</span>
                                            <Shortcut>Alt ↓</Shortcut>
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        {/* La confirmación se abre en el tick siguiente al cierre del menú (v0.1.461). */}
                                        <DropdownMenuItem danger onSelect={() => window.setTimeout(() => void remove(i), 0)} className="imcrm-min-h-10 md:imcrm-min-h-0">
                                            <Trash2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            {__('Quitar opción')}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>

                                {isStatus ? (
                                    <RowDetail label={__('Grupo')}>
                                        <Select
                                            value={opt.group ?? 'open'}
                                            onChange={(e) => patch(i, { group: e.target.value as StatusGroup })}
                                            aria-label={sprintf(__('Grupo de la opción %s'), opt.label.trim() || String(i + 1))}
                                            data-testid={`option-group-${i}`}
                                            className="imcrm-h-10 imcrm-text-xs md:imcrm-h-8"
                                        >
                                            {(['open', 'done', 'closed'] as const).map((g) => (
                                                <option key={g} value={g}>
                                                    {__(GROUP_LABEL[g])}
                                                </option>
                                            ))}
                                        </Select>
                                    </RowDetail>
                                ) : null}
                                {showValues ? (
                                    <RowDetail label={__('Valor')}>
                                        <Input
                                            value={opt.value}
                                            readOnly={!opt.draft}
                                            onChange={(e) => patch(i, { value: e.target.value })}
                                            placeholder={optionValueFor(opt.label, options, i)}
                                            aria-label={sprintf(__('Valor interno de la opción %s'), opt.label.trim() || String(i + 1))}
                                            aria-describedby={valuesHelpId}
                                            maxLength={MAX_OPTION_LENGTH}
                                            className={cn(
                                                'imcrm-h-10 imcrm-font-mono imcrm-text-xs md:imcrm-h-8',
                                                !opt.draft && 'imcrm-bg-muted imcrm-text-muted-foreground',
                                            )}
                                        />
                                    </RowDetail>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            )}

            {showValues && options.length > 0 ? (
                <p id={valuesHelpId} className="imcrm-text-[12px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                    {__('El valor interno es lo que queda guardado en los registros y lo que leen las integraciones. En una opción ya guardada no cambia, aunque le cambies el nombre.')}
                </p>
            ) : null}

            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <Button
                    ref={addRef}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addAfter(options.length - 1)}
                    className="imcrm-min-h-10 imcrm-gap-2 md:imcrm-min-h-0"
                >
                    <Plus className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Añadir opción')}
                </Button>
                {options.length > 0 ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-pressed={showValues}
                        onClick={() => setShowValues((v) => !v)}
                        className="imcrm-min-h-10 imcrm-px-2 imcrm-text-xs imcrm-font-normal imcrm-text-muted-foreground md:imcrm-min-h-0"
                    >
                        {showValues ? __('Ocultar valor interno') : __('Mostrar valor interno')}
                    </Button>
                ) : null}
            </div>
        </fieldset>
    );
}

/** Segunda línea de una opción, alineada con su etiqueta. */
function RowDetail({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
    return (
        <div className="imcrm-col-start-2 imcrm-flex imcrm-items-center imcrm-gap-2">
            <span className="imcrm-w-9 imcrm-shrink-0 imcrm-text-[11px] imcrm-text-muted-foreground" aria-hidden>
                {label}
            </span>
            <div className="imcrm-min-w-0 imcrm-flex-1">{children}</div>
        </div>
    );
}

function Shortcut({ children }: { children: React.ReactNode }): JSX.Element {
    return (
        <kbd className="imcrm-hidden imcrm-font-sans imcrm-text-[11px] imcrm-opacity-70 md:imcrm-inline" aria-hidden>
            {children}
        </kbd>
    );
}

/** Cuántos registros tienen una opción (la cuenta la hace la base: barata aun con miles). */
async function countRecordsWithOption(listId: number, fieldId: number, type: 'select' | 'multi_select', value: string): Promise<number> {
    const res = await api.post<{ value: unknown }>(`/lists/${listId}/aggregate`, {
        metric: 'count',
        filter_tree: {
            type: 'group',
            logic: 'and',
            children: [{ type: 'condition', field_id: fieldId, op: type === 'select' ? 'eq' : 'contains', value }],
        },
    });
    const n = Number(res.data.value);
    if (!Number.isFinite(n)) throw new Error('count');
    return n;
}
