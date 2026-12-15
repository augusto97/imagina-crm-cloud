import { Suspense, lazy, useMemo } from 'react';
import {
    COUNTRY_DIAL_CODES,
    LOOKUP_TARGET_TYPES,
    ROLLUP_MINMAX_TYPES,
    ROLLUP_NUMERIC_TYPES,
    optionStatusGroup,
    type StatusGroup,
} from '@imagina-base/shared';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';

import { FilterGroupView } from '@/admin/records/FilterGroupView';
import { AiFieldEditor } from './AiFieldEditor';
import { AutonumberFieldEditor } from './AutonumberFieldEditor';
import { ButtonFieldEditor } from './ButtonFieldEditor';
import { FieldRulesEditor } from './FieldRulesEditor';
import { makeGroup } from '@/admin/records/filterTree';
import { Button } from '@/components/ui/button';
import {
    ColorPicker,
    isHexColor,
    isPresetColor,
    type OptionColor,
} from '@/components/ui/color-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useFields } from '@/hooks/useFields';
import { useLists } from '@/hooks/useLists';
import { useRelationPaths, type RelationPath } from '@/hooks/useRelationPaths';
import { slugify } from '@/lib/slug';
import { __, sprintf } from '@/lib/i18n';
import type { FieldTypeSlug } from '@/types/field';
import type { FilterTree } from '@/types/record';

// Fórmulas (A1): el editor (y el lector/evaluador) se cargan al abrirlo.
const FormulaFieldEditor = lazy(() => import('./formula/FormulaFieldEditor').then((m) => ({ default: m.FormulaFieldEditor })));

/**
 * Editor de la propiedad `config` de un campo. Cambia su contenido
 * según el `type`: cada tipo tiene reglas distintas (select tiene
 * options, number tiene precision, relation tiene target_list_id, etc.).
 *
 * El config se guarda directo como `field.config` JSON en el backend,
 * y el RecordValidator/FieldType correspondiente lo interpreta. Aquí
 * solo damos UI; la validación final la hace PHP.
 */
interface FieldConfigEditorProps {
    type: FieldTypeSlug | '';
    config: Record<string, unknown>;
    onChange: (next: Record<string, unknown>) => void;
    /** Solo lo necesita el editor `computed` para listar los otros
     * campos de la lista que pueden ser inputs. */
    listId?: number;
    /** Field ID actual (en edición) — para excluirlo de los inputs
     * elegibles del computed (no puede referenciarse a sí mismo). */
    currentFieldId?: number;
}

export function FieldConfigEditor(props: FieldConfigEditorProps): JSX.Element | null {
    const typeEditor = <TypeConfigEditor {...props} />;
    // v0.1.300 — valor por defecto y validaciones (sólo campos que se escriben a mano).
    const rules = <FieldRulesEditor {...props} />;
    return (
        <>
            {typeEditor}
            {rules}
        </>
    );
}

function TypeConfigEditor({
    type,
    config,
    onChange,
    listId,
    currentFieldId,
}: FieldConfigEditorProps): JSX.Element | null {
    // Campo «Botón»: apariencia, acciones, condición, roles y portal.
    if (type === 'button') {
        return <ButtonFieldEditor config={config} onChange={onChange} listId={listId} currentFieldId={currentFieldId} />;
    }
    // Fórmulas (A1).
    if (type === 'formula') {
        return (
            <Suspense fallback={<p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Cargando el editor de fórmulas…')}</p>}>
                <FormulaFieldEditor config={config} onChange={onChange} listId={listId} currentFieldId={currentFieldId} />
            </Suspense>
        );
    }
    // v0.1.300 — ID automático.
    if (type === 'autonumber') {
        return <AutonumberFieldEditor config={config} onChange={onChange} listId={listId} currentFieldId={currentFieldId} />;
    }
    if (type === 'select' || type === 'multi_select') {
        return <OptionsEditor config={config} onChange={onChange} statusGroups={type === 'select'} />;
    }
    // v0.1.300 — el largo máximo de texto vive en "Validaciones" (FieldRulesEditor),
    // con el mínimo y un mensaje propio.
    if (type === 'number') {
        return <PrecisionEditor config={config} onChange={onChange} />;
    }
    if (type === 'currency') {
        return <CurrencyEditor config={config} onChange={onChange} />;
    }
    if (type === 'relation') {
        return <RelationEditor config={config} onChange={onChange} />;
    }
    // v0.1.300 — "Marcada por defecto" vive en "Valor por defecto" (FieldRulesEditor):
    // la clave vieja `config.default` nunca se guardaba (el schema la descartaba).
    if (type === 'computed') {
        return (
            <ComputedEditor
                config={config}
                onChange={onChange}
                listId={listId}
                currentFieldId={currentFieldId}
            />
        );
    }
    if (type === 'date' || type === 'datetime') {
        return <DateHighlightEditor config={config} onChange={onChange} />;
    }
    // v0.1.170 — a través de una relación.
    if (type === 'lookup') {
        return <LookupEditor config={config} onChange={onChange} listId={listId} />;
    }
    if (type === 'rollup') {
        return <RollupEditor config={config} onChange={onChange} listId={listId} />;
    }
    // v0.1.277 — campo con IA.
    if (type === 'ai') {
        return <AiFieldEditor config={config} onChange={onChange} listId={listId} currentFieldId={currentFieldId} />;
    }
    // v0.1.158
    if (type === 'phone') {
        return <PhoneEditor config={config} onChange={onChange} />;
    }
    if (type === 'rating') {
        return <RatingEditor config={config} onChange={onChange} />;
    }
    if (type === 'percent') {
        return <PercentEditor config={config} onChange={onChange} />;
    }
    if (type === 'duration') {
        return <DurationEditor config={config} onChange={onChange} />;
    }
    // v0.1.291 — tiempo registrado: sólo el formato (el valor lo suma el servidor).
    if (type === 'time_tracked') {
        return <TimeTrackedEditor config={config} onChange={onChange} />;
    }
    // v0.1.210 — un enlace puede mostrarse como miniatura (la foto de un producto).
    if (type === 'url') {
        return <UrlDisplayEditor config={config} onChange={onChange} />;
    }
    // C1 — equipo: uno o varios.
    if (type === 'team') {
        return <TeamFieldEditor config={config} onChange={onChange} />;
    }
    // v0.1.426 — archivos: «Sólo imágenes» lo vuelve un campo «Imagen».
    if (type === 'file') {
        return <FileFieldEditor config={config} onChange={onChange} />;
    }
    // email/user: no requieren config extra.
    return null;
}

/**
 * v0.1.426 — Campo de archivos: «Sólo imágenes» (el campo «Imagen»). Con la
 * casilla, el selector sólo ofrece imágenes, el servidor rechaza lo que no lo
 * es y en la tabla se ven como miniatura. Lo que el campo ya tenía guardado no
 * se toca: un PDF viejo sigue ahí, sólo no se pueden sumar más.
 */
function FileFieldEditor({ config, onChange }: SubProps): JSX.Element {
    const onlyImages = config.only_images === true;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-p-3">
            <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    checked={onlyImages}
                    onChange={(e) => {
                        const next = { ...config };
                        if (e.target.checked) next.only_images = true;
                        else delete next.only_images;
                        onChange(next);
                    }}
                    data-testid="imcrm-file-only-images"
                />
                {__('Sólo imágenes')}
            </label>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Acepta PNG, JPG, GIF, WebP o AVIF y las muestra como miniatura en la tabla, la ficha y las tarjetas. Los archivos que el campo ya tenía se conservan.')}
            </p>
        </div>
    );
}

/**
 * C1 — Campo «Equipo»: si admite varios equipos a la vez (un registro que
 * atienden Ventas y Soporte) o uno solo. Pasar de varios a uno no borra lo
 * guardado: los registros con varios se ven igual y al editarlos se elige uno.
 */
function TeamFieldEditor({ config, onChange }: SubProps): JSX.Element {
    const multiple = config.multiple === true;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-p-3">
            <label className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    className="imcrm-mt-0.5"
                    checked={multiple}
                    onChange={(e) => onChange({ ...config, multiple: e.target.checked })}
                    data-testid="team-field-multiple"
                />
                <span className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                    <span className="imcrm-font-medium">{__('Permitir varios equipos')}</span>
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Un registro puede quedar a cargo de más de un equipo a la vez (por ejemplo, Ventas y Soporte).')}
                    </span>
                </span>
            </label>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Los equipos se crean y se editan en Ajustes → Equipos. En Permisos de la lista puedes usar este campo para que cada equipo vea «los asignados» a él.')}
            </p>
        </div>
    );
}

interface SubProps {
    config: Record<string, unknown>;
    onChange: (next: Record<string, unknown>) => void;
}

interface OptionRow {
    value: string;
    label: string;
    color: OptionColor | null;
    /** v0.1.502 (A17) — abierto, hecho o cerrado (sólo si el campo es el estado). */
    group: StatusGroup | null;
}

const GROUP_LABEL: Record<StatusGroup, string> = { open: 'Abierto', done: 'Hecho', closed: 'Cerrado' };

/** Acepta tanto preset names (`'rose'`) como hex (`#rrggbb`). */
function isAcceptableColor(c: string): boolean {
    return isPresetColor(c) || isHexColor(c);
}

function OptionsEditor({ config, onChange, statusGroups = false }: SubProps & { statusGroups?: boolean }): JSX.Element {
    const options = useMemo<OptionRow[]>(() => {
        const raw = config.options;
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((o): o is { value?: unknown; label?: unknown; color?: unknown; group?: unknown } =>
                typeof o === 'object' && o !== null,
            )
            .map((o) => ({
                value: typeof o.value === 'string' ? o.value : String(o.value ?? ''),
                label: typeof o.label === 'string' ? o.label : String(o.label ?? ''),
                // Acepta tanto presets nombrados como hex (#rrggbb).
                // Si el string no matchea ninguno, descartamos (null) —
                // probablemente venía de un import o config corrupto.
                color: typeof o.color === 'string' && isAcceptableColor(o.color)
                    ? o.color
                    : null,
                group: o.group === 'open' || o.group === 'done' || o.group === 'closed' ? o.group : null,
            }));
    }, [config.options]);
    // v0.1.502 (A17) — «Es el estado de la lista»: cada opción dice si está
    // abierta, hecha o cerrada. Lo usan Mi trabajo, los vencidos, el ✓ de la
    // ficha y el aviso al cerrar (antes se adivinaba por la etiqueta).
    const isStatus = statusGroups && options.some((o) => o.group !== null);
    const setStatus = (on: boolean): void =>
        setOptions(options.map((o) => ({ ...o, group: on ? optionStatusGroup({ value: o.value, label: o.label }) : null })));

    const setOptions = (next: OptionRow[]): void => {
        // Persistimos `color` solo cuando es no-null para no inflar
        // el JSON con valores vacíos y no romper opciones legacy.
        onChange({
            ...config,
            options: next.map((o) => ({
                value: o.value,
                label: o.label,
                ...(o.color ? { color: o.color } : {}),
                ...(o.group ? { group: o.group } : {}),
            })),
        });
    };

    const addRow = (): void => setOptions([...options, { value: '', label: '', color: null, group: isStatus ? 'open' : null }]);
    const cols = isStatus ? 'imcrm-grid-cols-[2.25rem_1fr_1fr_6.5rem_auto]' : 'imcrm-grid-cols-[2.25rem_1fr_1fr_auto]';

    return (
        <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4 imcrm-shadow-imcrm-sm">
            <legend className="imcrm-px-1.5 imcrm-text-[10px] imcrm-font-bold imcrm-uppercase imcrm-tracking-[0.08em] imcrm-text-muted-foreground">
                {__('Opciones')}
            </legend>
            <p className="imcrm-text-[12px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                {__('Escribe la etiqueta que se ve; el valor interno se completa solo (puedes cambiarlo). El color es opcional.')}
            </p>
            {statusGroups ? (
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
                <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-warning/40 imcrm-bg-warning/5 imcrm-px-3 imcrm-py-3 imcrm-text-[12px] imcrm-text-warning">
                    {__('Agrega al menos una opción para que el campo se pueda usar.')}
                </div>
            ) : (
                <ul className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                    <li className={`imcrm-grid ${cols} imcrm-gap-2 imcrm-text-[10px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-[0.08em] imcrm-text-muted-foreground`}>
                        <span>{__('Color')}</span>
                        <span>{__('Etiqueta')}</span>
                        <span>{__('Valor interno')}</span>
                        {isStatus ? <span>{__('Grupo')}</span> : null}
                        <span aria-hidden />
                    </li>
                    {options.map((opt, i) => (
                        <li
                            key={i}
                            className={`imcrm-grid ${cols} imcrm-items-center imcrm-gap-2`}
                        >
                            <ColorPicker
                                value={opt.color}
                                onChange={(color) => {
                                    const next = [...options];
                                    next[i] = { ...next[i]!, color };
                                    setOptions(next);
                                }}
                            />
                            <Input
                                value={opt.label}
                                onChange={(e) => {
                                    const next = [...options];
                                    const prev = next[i]!;
                                    // v0.1.252 — el valor interno se completa SOLO a
                                    // partir de la etiqueta (mientras nadie lo haya
                                    // tocado). Antes quedaba vacío y crear el campo
                                    // fallaba con «Config inválida…».
                                    const auto = prev.value === '' || prev.value === optionValueFor(prev.label, options, i);
                                    next[i] = {
                                        ...prev,
                                        label: e.target.value,
                                        value: auto ? optionValueFor(e.target.value, options, i) : prev.value,
                                    };
                                    setOptions(next);
                                }}
                                placeholder={__('Activo')}
                                aria-label={__('Etiqueta')}
                            />
                            <Input
                                value={opt.value}
                                onChange={(e) => {
                                    const next = [...options];
                                    next[i] = { ...next[i]!, value: e.target.value };
                                    setOptions(next);
                                }}
                                placeholder="activo"
                                aria-label={__('Valor interno')}
                                className="imcrm-font-mono imcrm-text-xs"
                            />
                            {isStatus ? (
                                <select
                                    value={opt.group ?? 'open'}
                                    onChange={(e) => {
                                        const next = [...options];
                                        next[i] = { ...next[i]!, group: e.target.value as StatusGroup };
                                        setOptions(next);
                                    }}
                                    aria-label={__('Grupo')}
                                    data-testid={`option-group-${i}`}
                                    className="imcrm-h-9 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-xs"
                                >
                                    {(['open', 'done', 'closed'] as const).map((g) => (
                                        <option key={g} value={g}>
                                            {__(GROUP_LABEL[g])}
                                        </option>
                                    ))}
                                </select>
                            ) : null}
                            <span className="imcrm-flex imcrm-items-center">
                                {/* v0.1.107 — reordenar opciones: el orden del
                                  * array ES el orden en popovers, chips y kanban. */}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={i === 0}
                                    onClick={() => {
                                        const next = [...options];
                                        const [row] = next.splice(i, 1);
                                        next.splice(i - 1, 0, row!);
                                        setOptions(next);
                                    }}
                                    aria-label={__('Subir opción')}
                                    title={__('Subir')}
                                >
                                    <ChevronUp className="imcrm-h-4 imcrm-w-4" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={i === options.length - 1}
                                    onClick={() => {
                                        const next = [...options];
                                        const [row] = next.splice(i, 1);
                                        next.splice(i + 1, 0, row!);
                                        setOptions(next);
                                    }}
                                    aria-label={__('Bajar opción')}
                                    title={__('Bajar')}
                                >
                                    <ChevronDown className="imcrm-h-4 imcrm-w-4" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setOptions(options.filter((_, j) => j !== i))}
                                    aria-label={__('Eliminar opción')}
                                >
                                    <Trash2 className="imcrm-h-4 imcrm-w-4" />
                                </Button>
                            </span>
                        </li>
                    ))}
                </ul>
            )}

            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addRow}
                className="imcrm-self-start imcrm-gap-2"
            >
                <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                {__('Añadir opción')}
            </Button>
        </fieldset>
    );
}

function PrecisionEditor({ config, onChange }: SubProps): JSX.Element {
    const precision = typeof config.precision === 'number' ? config.precision : 0;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('Precisión decimal')}</Label>
            <Select
                value={precision}
                onChange={(e) => onChange({ ...config, precision: Number(e.target.value) })}
            >
                <option value={0}>{__('Entero (sin decimales)')}</option>
                <option value={1}>{__('1 decimal')}</option>
                <option value={2}>{__('2 decimales')}</option>
                <option value={4}>{__('4 decimales')}</option>
            </Select>
        </div>
    );
}

function CurrencyEditor({ config, onChange }: SubProps): JSX.Element {
    const currency = typeof config.currency === 'string' ? config.currency : 'USD';
    const precision = typeof config.precision === 'number' ? config.precision : 2;
    return (
        <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label>{__('Moneda')}</Label>
                <Input
                    value={currency}
                    onChange={(e) => onChange({ ...config, currency: e.target.value.toUpperCase() })}
                    placeholder="USD"
                    maxLength={3}
                />
            </div>
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label>{__('Decimales')}</Label>
                <Select
                    value={precision}
                    onChange={(e) => onChange({ ...config, precision: Number(e.target.value) })}
                >
                    <option value={0}>0</option>
                    <option value={2}>2</option>
                    <option value={4}>4</option>
                </Select>
            </div>
        </div>
    );
}

/**
 * Teléfono: qué país se le asume a un número escrito o importado SIN
 * indicativo. Arranca con la región del navegador (un admin colombiano ve
 * Colombia) en vez de imponer un default arbitrario.
 */
function PhoneEditor({ config, onChange }: SubProps): JSX.Element {
    const current = typeof config.default_country === 'string' ? config.default_country : '';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('País por defecto')}</Label>
            <Select
                value={current || guessRegion()}
                onChange={(e) => onChange({ ...config, default_country: e.target.value })}
            >
                {COUNTRY_DIAL_CODES.map((c) => (
                    <option key={c.iso2} value={c.iso2}>
                        {c.name} (+{c.dial})
                    </option>
                ))}
            </Select>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Se usa cuando alguien escribe o importa un número sin indicativo. Un número con + conserva SU país.')}
            </p>
        </div>
    );
}

/** Región del navegador (`es-CO` → `CO`), con EE.UU. como último recurso. */
function guessRegion(): string {
    try {
        const parts = (navigator.language || '').split('-');
        const region = parts.length > 1 ? String(parts[parts.length - 1]).toUpperCase() : '';
        if (COUNTRY_DIAL_CODES.some((c) => c.iso2 === region)) return region;
    } catch {
        // sin navigator (SSR/tests): al default.
    }
    return 'US';
}

function RatingEditor({ config, onChange }: SubProps): JSX.Element {
    const max = typeof config.max === 'number' ? config.max : 5;
    const icon = typeof config.icon === 'string' ? config.icon : 'star';
    return (
        <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label>{__('Cantidad')}</Label>
                <Select value={max} onChange={(e) => onChange({ ...config, max: Number(e.target.value) })}>
                    {[3, 5, 10].map((n) => (
                        <option key={n} value={n}>
                            {n}
                        </option>
                    ))}
                </Select>
            </div>
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label>{__('Icono')}</Label>
                <Select value={icon} onChange={(e) => onChange({ ...config, icon: e.target.value })}>
                    <option value="star">{__('Estrella')}</option>
                    <option value="heart">{__('Corazón')}</option>
                    <option value="flame">{__('Llama')}</option>
                </Select>
            </div>
        </div>
    );
}

function PercentEditor({ config, onChange }: SubProps): JSX.Element {
    const precision = typeof config.precision === 'number' ? config.precision : 0;
    const showBar = config.show_bar !== false;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label>{__('Decimales')}</Label>
                <Select
                    value={precision}
                    onChange={(e) => onChange({ ...config, precision: Number(e.target.value) })}
                >
                    <option value={0}>0</option>
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                </Select>
            </div>
            <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    checked={showBar}
                    onChange={(e) => onChange({ ...config, show_bar: e.target.checked })}
                />
                {__('Mostrar barra de avance')}
            </label>
        </div>
    );
}

function DurationEditor({ config, onChange }: SubProps): JSX.Element {
    const format = typeof config.format === 'string' ? config.format : 'hm';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('Formato')}</Label>
            <Select value={format} onChange={(e) => onChange({ ...config, format: e.target.value })}>
                <option value="hm">{__('1h 30m')}</option>
                <option value="clock">{__('1:30')}</option>
            </Select>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Se puede escribir de cualquier forma (90, 1:30, 1h 30m): siempre se guarda en minutos.')}
            </p>
        </div>
    );
}

function TimeTrackedEditor({ config, onChange }: SubProps): JSX.Element {
    const format = typeof config.format === 'string' ? config.format : 'hm';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('Formato')}</Label>
            <Select value={format} onChange={(e) => onChange({ ...config, format: e.target.value })}>
                <option value="hm">{__('12h 30m')}</option>
                <option value="clock">{__('12:30')}</option>
            </Select>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Suma el tiempo que el equipo carga en cada registro (con el cronómetro o a mano, desde la ficha). Se filtra, ordena y suma en el pie y en los tableros; no se escribe a mano.')}
            </p>
        </div>
    );
}

function UrlDisplayEditor({ config, onChange }: SubProps): JSX.Element {
    const display = config.display === 'image' ? 'image' : 'link';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('Mostrar como')}</Label>
            <Select
                value={display}
                onChange={(e) => onChange({ ...config, display: e.target.value === 'image' ? 'image' : undefined })}
                data-testid="imcrm-url-display"
            >
                <option value="link">{__('Enlace')}</option>
                <option value="image">{__('Imagen (miniatura)')}</option>
            </Select>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Con «Imagen», la dirección de una foto (.jpg, .png, .webp…) se ve como miniatura en la tabla y en la ficha.')}
            </p>
        </div>
    );
}

function RelationEditor({ config, onChange }: SubProps): JSX.Element {
    const lists = useLists();
    const targetId = typeof config.target_list_id === 'number' ? config.target_list_id : 0;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label>{__('Lista relacionada')}</Label>
            <Select
                value={targetId}
                onChange={(e) => onChange({ ...config, target_list_id: Number(e.target.value) })}
            >
                <option value={0}>{__('Elige…')}</option>
                {(lists.data ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                        {l.name}
                    </option>
                ))}
            </Select>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('El campo permitirá vincular registros de esta lista.')}
            </p>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────
// Lookup / Rollup — a través de una relación (v0.1.170, ADR-S19)
// ─────────────────────────────────────────────────────────────────────

interface ThroughEditorProps extends SubProps {
    listId?: number;
}

/**
 * Config sin los "vacíos" (0 / ''): el backend valida los ids como enteros
 * positivos, así que "sin elegir" se representa OMITIENDO la clave.
 */
function cleanThrough(next: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...next };
    for (const k of ['relation_field_id', 'target_field_id']) {
        const v = out[k];
        if (v === 0 || v === '' || v === null || v === undefined) delete out[k];
    }
    return out;
}

/** Etiqueta humana de un camino: hacia afuera o hacia adentro. */
function pathLabel(p: RelationPath): string {
    return p.direction === 'forward'
        ? sprintf(
              /* translators: 1: relation field label, 2: other list name */
              __('%1$s → %2$s'),
              p.relation_label,
              p.other_list_name,
          )
        : sprintf(
              /* translators: 1: other list name, 2: relation field label */
              __('%1$s que apuntan aquí (por «%2$s»)'),
              p.other_list_name,
              p.relation_label,
          );
}

/**
 * Selector de la relación (las propias y las que apuntan a esta lista).
 * Cambiar la relación resetea el campo destino: es de OTRA lista.
 */
function RelationPathSelect({
    listId,
    value,
    onChange,
}: {
    listId?: number;
    value: number;
    onChange: (path: RelationPath | null) => void;
}): JSX.Element {
    const paths = useRelationPaths(listId);
    const options = paths.data ?? [];
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Label className="imcrm-text-xs">{__('Relación')}</Label>
            <Select
                value={value}
                onChange={(e) => {
                    const id = Number(e.target.value);
                    onChange(options.find((p) => p.relation_field_id === id) ?? null);
                }}
                data-testid="through-relation"
            >
                <option value={0}>{__('Elige…')}</option>
                {options.map((p) => (
                    <option key={p.relation_field_id} value={p.relation_field_id}>
                        {pathLabel(p)}
                    </option>
                ))}
            </Select>
            {paths.isSuccess && options.length === 0 && (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Esta lista no tiene relaciones todavía: crea primero un campo de tipo Relación (aquí o en la lista que quieras conectar).')}
                </p>
            )}
        </div>
    );
}

function LookupEditor({ config, onChange, listId }: ThroughEditorProps): JSX.Element {
    const paths = useRelationPaths(listId);
    const relId = typeof config.relation_field_id === 'number' ? config.relation_field_id : 0;
    const path = (paths.data ?? []).find((p) => p.relation_field_id === relId) ?? null;
    const otherFields = useFields(path?.other_list_id);
    const targetId = typeof config.target_field_id === 'number' ? config.target_field_id : 0;
    const eligible = (otherFields.data ?? []).filter((f) => LOOKUP_TARGET_TYPES.includes(f.type));
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <RelationPathSelect
                listId={listId}
                value={relId}
                onChange={(p) => onChange(cleanThrough({ ...config, relation_field_id: p?.relation_field_id ?? 0, target_field_id: 0 }))}
            />
            {path && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label className="imcrm-text-xs">
                        {sprintf(
                            /* translators: %s: other list name */
                            __('Campo de %s a mostrar'),
                            path.other_list_name,
                        )}
                    </Label>
                    <Select
                        value={targetId}
                        onChange={(e) => onChange(cleanThrough({ ...config, target_field_id: Number(e.target.value) }))}
                        data-testid="through-target"
                    >
                        <option value={0}>{__('Elige…')}</option>
                        {eligible.map((f) => (
                            <option key={f.id} value={f.id}>
                                {f.label}
                            </option>
                        ))}
                    </Select>
                </div>
            )}
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Se lee del registro vinculado en cada consulta: si allá cambia, aquí cambia. No se puede editar.')}
            </p>
        </div>
    );
}

const ROLLUP_OPS: Array<{ slug: string; label: string; needsTarget: boolean }> = [
    { slug: 'count', label: __('Contar registros'), needsTarget: false },
    { slug: 'sum', label: __('Sumar'), needsTarget: true },
    { slug: 'avg', label: __('Promediar'), needsTarget: true },
    { slug: 'min', label: __('Mínimo (o fecha más antigua)'), needsTarget: true },
    { slug: 'max', label: __('Máximo (o fecha más reciente)'), needsTarget: true },
];

function RollupEditor({ config, onChange, listId }: ThroughEditorProps): JSX.Element {
    const paths = useRelationPaths(listId);
    const relId = typeof config.relation_field_id === 'number' ? config.relation_field_id : 0;
    const path = (paths.data ?? []).find((p) => p.relation_field_id === relId) ?? null;
    const otherFields = useFields(path?.other_list_id);
    const operation = typeof config.operation === 'string' ? config.operation : 'count';
    const opDef = ROLLUP_OPS.find((o) => o.slug === operation) ?? ROLLUP_OPS[0]!;
    const targetId = typeof config.target_field_id === 'number' ? config.target_field_id : 0;
    const allowed = operation === 'sum' || operation === 'avg' ? ROLLUP_NUMERIC_TYPES : ROLLUP_MINMAX_TYPES;
    const eligible = (otherFields.data ?? []).filter((f) => allowed.includes(f.type));
    const filterTree = (config.filter_tree as FilterTree | undefined) ?? null;
    const hasFilter = filterTree !== null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <RelationPathSelect
                listId={listId}
                value={relId}
                onChange={(p) => {
                    const next: Record<string, unknown> = {
                        ...config,
                        relation_field_id: p?.relation_field_id ?? 0,
                        target_field_id: 0,
                    };
                    delete next.filter_tree; // el filtro es sobre la OTRA lista
                    onChange(cleanThrough(next));
                }}
            />
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label className="imcrm-text-xs">{__('Operación')}</Label>
                <Select
                    value={operation}
                    onChange={(e) => onChange(cleanThrough({ ...config, operation: e.target.value, target_field_id: 0 }))}
                    data-testid="through-operation"
                >
                    {ROLLUP_OPS.map((o) => (
                        <option key={o.slug} value={o.slug}>
                            {o.label}
                        </option>
                    ))}
                </Select>
            </div>
            {path && opDef.needsTarget && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label className="imcrm-text-xs">
                        {sprintf(
                            /* translators: %s: other list name */
                            __('Campo de %s'),
                            path.other_list_name,
                        )}
                    </Label>
                    <Select
                        value={targetId}
                        onChange={(e) => onChange(cleanThrough({ ...config, target_field_id: Number(e.target.value) }))}
                        data-testid="through-target"
                    >
                        <option value={0}>{__('Elige…')}</option>
                        {eligible.map((f) => (
                            <option key={f.id} value={f.id}>
                                {f.label}
                            </option>
                        ))}
                    </Select>
                </div>
            )}
            {path && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                        <input
                            type="checkbox"
                            checked={hasFilter}
                            data-testid="through-filter-toggle"
                            onChange={(e) => {
                                if (e.target.checked) {
                                    onChange({ ...config, filter_tree: makeGroup('and', []) });
                                } else {
                                    const next = { ...config };
                                    delete next.filter_tree;
                                    onChange(next);
                                }
                            }}
                        />
                        {sprintf(
                            /* translators: %s: other list name */
                            __('Solo los registros de %s que cumplan…'),
                            path.other_list_name,
                        )}
                    </label>
                    {hasFilter && filterTree && (
                        <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-2">
                            <FilterGroupView
                                root={filterTree}
                                path={[]}
                                fields={otherFields.data ?? []}
                                listId={path.other_list_id}
                                onRootChange={(next) => onChange({ ...config, filter_tree: next })}
                            />
                        </div>
                    )}
                </div>
            )}
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Se calcula en cada consulta sobre los registros vinculados. Sirve para filtrar y ordenar ("deuda > 0") y se suma en el pie de la tabla.')}
            </p>
        </div>
    );
}

/**
 * Config de date/datetime: opt-in para pintar en rojo los valores
 * vencidos (anteriores a hoy). Opt-in porque no toda fecha es una
 * fecha límite — un cumpleaños pasado no está "vencido".
 */
function DateHighlightEditor({ config, onChange }: SubProps): JSX.Element {
    const enabled = config.highlight_overdue === true;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => {
                        if (e.target.checked) {
                            onChange({ ...config, highlight_overdue: true });
                        } else {
                            const next = { ...config };
                            delete next.highlight_overdue;
                            onChange(next);
                        }
                    }}
                />
                {__('Resaltar vencidas')}
            </label>
            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                {__('Las fechas anteriores a hoy se muestran en rojo (útil para fechas límite).')}
            </p>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────
// Computed (campo calculado)
// ─────────────────────────────────────────────────────────────────────

interface ComputedOpDef {
    slug: string;
    label: string;
    /** Cuántos inputs requiere (fixed) o `[min, max]`. */
    arity: number | [number, number];
    /** Tipos de field aceptables como input (filtra el dropdown). */
    inputTypes: string[];
    /** Texto de ayuda mostrado abajo del operador. */
    hint: string;
}

const COMPUTED_OPS: ComputedOpDef[] = [
    {
        slug: 'date_diff_months',
        label: __('Diferencia en meses'),
        arity: 2,
        inputTypes: ['date', 'datetime'],
        hint: __('months(B) − months(A). Positivo si B es posterior a A; negativo si A es posterior.'),
    },
    {
        slug: 'date_diff_days',
        label: __('Diferencia en días'),
        arity: 2,
        inputTypes: ['date', 'datetime'],
        hint: __('Días entre A y B. Positivo si B es posterior.'),
    },
    {
        slug: 'sum',
        label: __('Suma'),
        arity: [2, 10],
        inputTypes: ['number', 'currency', 'computed', 'rollup'],
        hint: __('Suma de todos los inputs numéricos.'),
    },
    {
        slug: 'product',
        label: __('Producto'),
        arity: [2, 10],
        inputTypes: ['number', 'currency', 'computed', 'rollup'],
        hint: __('Multiplica todos los inputs.'),
    },
    {
        slug: 'subtract',
        label: __('Resta'),
        arity: 2,
        inputTypes: ['number', 'currency', 'computed', 'rollup'],
        hint: __('A − B.'),
    },
    {
        slug: 'divide',
        label: __('División'),
        arity: 2,
        inputTypes: ['number', 'currency', 'computed', 'rollup'],
        hint: __('A / B. Si B es 0, el campo queda vacío.'),
    },
    {
        slug: 'concat',
        label: __('Concatenar texto'),
        arity: [2, 10],
        inputTypes: ['text', 'long_text', 'email', 'url', 'select', 'computed'],
        hint: __('Une los inputs en un solo texto, separados por el separador.'),
    },
    {
        slug: 'abs',
        label: __('Valor absoluto'),
        arity: 1,
        inputTypes: ['number', 'currency', 'computed', 'rollup'],
        hint: __('Valor absoluto (siempre positivo) del input.'),
    },
];

interface ComputedEditorProps extends SubProps {
    listId?: number;
    currentFieldId?: number;
}

function ComputedEditor({
    config,
    onChange,
    listId,
    currentFieldId,
}: ComputedEditorProps): JSX.Element {
    const fields = useFields(listId);
    const operation = typeof config.operation === 'string' ? config.operation : '';
    const opDef = COMPUTED_OPS.find((o) => o.slug === operation);
    const inputs = Array.isArray(config.inputs) ? (config.inputs as number[]) : [];

    const eligibleFields = (fields.data ?? []).filter((f) => {
        if (currentFieldId !== undefined && f.id === currentFieldId) return false;
        if (!opDef) return true;
        return opDef.inputTypes.includes(f.type);
    });

    const setOperation = (slug: string): void => {
        // Reset inputs al cambiar la operación (los aceptables cambian).
        onChange({ ...config, operation: slug, inputs: [] });
    };

    const setInputAt = (idx: number, fieldId: number): void => {
        const next = [...inputs];
        next[idx] = fieldId;
        onChange({ ...config, inputs: next });
    };

    const addInput = (): void => {
        onChange({ ...config, inputs: [...inputs, 0] });
    };

    const removeInput = (idx: number): void => {
        onChange({ ...config, inputs: inputs.filter((_, i) => i !== idx) });
    };

    const setSeparator = (sep: string): void => {
        onChange({ ...config, separator: sep });
    };

    const minInputs = typeof opDef?.arity === 'number' ? opDef.arity : opDef?.arity[0] ?? 2;
    const maxInputs = typeof opDef?.arity === 'number' ? opDef.arity : opDef?.arity[1] ?? 10;
    const canAdd = inputs.length < maxInputs;

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label className="imcrm-text-xs">{__('Operación')}</Label>
                <Select
                    value={operation}
                    onChange={(e) => setOperation(e.target.value)}
                >
                    <option value="">{__('Elige…')}</option>
                    {COMPUTED_OPS.map((op) => (
                        <option key={op.slug} value={op.slug}>
                            {op.label}
                        </option>
                    ))}
                </Select>
                {opDef !== undefined && (
                    <p className="imcrm-text-[10px] imcrm-text-muted-foreground">
                        {opDef.hint}
                    </p>
                )}
            </div>

            {opDef !== undefined && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label className="imcrm-text-xs">
                        {opDef.arity === 2 || (Array.isArray(opDef.arity) && opDef.arity[0] === 2 && opDef.arity[1] === 2)
                            ? __('Campos A y B')
                            : __('Campos de entrada')}
                    </Label>
                    {Array.from({ length: Math.max(inputs.length, minInputs) }).map((_, i) => {
                        const value = inputs[i] ?? 0;
                        const isFixed = typeof opDef.arity === 'number';
                        const canRemove = !isFixed && inputs.length > minInputs;
                        return (
                            <div key={i} className="imcrm-flex imcrm-items-center imcrm-gap-2">
                                <span className="imcrm-w-6 imcrm-text-xs imcrm-text-muted-foreground">
                                    {opDef.arity === 2 ? (i === 0 ? 'A' : 'B') : `#${i + 1}`}
                                </span>
                                <Select
                                    value={value}
                                    onChange={(e) => setInputAt(i, Number(e.target.value))}
                                    className="imcrm-flex-1"
                                >
                                    <option value={0}>{__('Elige un campo…')}</option>
                                    {eligibleFields.map((f) => (
                                        <option key={f.id} value={f.id}>
                                            {f.label}
                                            {f.type === 'computed' ? ` (${__('calculado')})` : ''}
                                            {f.type === 'rollup' ? ` (${__('rollup')})` : ''}
                                        </option>
                                    ))}
                                </Select>
                                {canRemove && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => removeInput(i)}
                                        aria-label={__('Quitar input')}
                                    >
                                        <Trash2 className="imcrm-h-4 imcrm-w-4" />
                                    </Button>
                                )}
                            </div>
                        );
                    })}
                    {canAdd && Array.isArray(opDef.arity) && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={addInput}
                            className="imcrm-self-start imcrm-gap-2"
                        >
                            <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                            {__('Añadir input')}
                        </Button>
                    )}
                </div>
            )}

            {opDef?.slug === 'concat' && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label className="imcrm-text-xs">{__('Separador')}</Label>
                    <Input
                        type="text"
                        value={typeof config.separator === 'string' ? config.separator : ' '}
                        onChange={(e) => setSeparator(e.target.value)}
                        placeholder={__('Ej. " " o " - "')}
                    />
                </div>
            )}
        </div>
    );
}

/** Valor interno de una opción a partir de su etiqueta, sin chocar con las otras. */
function optionValueFor(label: string, options: Array<{ value: string }>, index: number): string {
    const base = slugify(label) || '';
    if (base === '') return '';
    const taken = new Set(options.filter((_, j) => j !== index).map((o) => o.value));
    let candidate = base;
    for (let n = 2; taken.has(candidate); n++) candidate = `${base}_${n}`;
    return candidate;
}
