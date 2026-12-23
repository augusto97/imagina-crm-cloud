import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AiFieldValue } from '../AiFieldValue';
import { ExternalLink, Lock, Mail, Pencil, Phone } from 'lucide-react';
import { fileFieldOnlyImages, formatPhone, isDataField, teamIdsOf } from '@imagina-base/shared';

import { Input } from '@/components/ui/input';
import { RelationPicker } from '@/components/fields/RelationPicker';
import { TeamPicker } from '@/components/fields/TeamPicker';
import { OptionPicker } from '@/components/ui/option-picker';
import { Textarea } from '@/components/ui/textarea';
import { UserPicker } from '@/components/ui/user-picker';
import { DateCellEditor } from '@/admin/records/DateCellEditor';
import { FileFieldControl } from '@/admin/records/FileFieldControl';
import { maxFilesOf } from '@/admin/records/fileIds';
import { useFieldError } from '@/lib/fieldError';
import { fieldIconOf } from '@/lib/fieldTypeIcons';
import { isImageUrlField } from '@/lib/imageProxy';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';
import { FieldHistoryButton } from '@/admin/records/history/FieldHistory';
import { ScanFieldButton } from '@/admin/scan/ScanFieldButton';

import { DurationControl } from '@/components/fields/DurationControl';
import { NumberInput } from '@/components/fields/NumberInput';
import { PhoneControl } from '@/components/fields/PhoneControl';
import { RatingControl, type RatingIcon } from '@/components/fields/RatingControl';

import { isDerivedFieldType } from '@/lib/fieldTypeCatalog';
import { isUnreadNumber } from '@/lib/numberText';

import { FieldValueDisplay } from './FieldValueDisplay';
import { ButtonFieldControl } from '../buttons/ButtonFieldControl';
import { PresenceMark } from '../presence/PresenceMark';
import { useEditPresence } from '../presence/RecordPresence';
import { isCheckedValue } from '../renderCellValue';

interface CompactFieldRowProps {
    field: FieldEntity;
    /** Necesario para que OptionPicker pueda crear opciones inline. */
    listId: number | string;
    /**
     * Record al que pertenece la fila (si ya existe): habilita la
     * sección "Recurrente" del date picker. En creación va undefined.
     */
    recordId?: number;
    value: unknown;
    onChange: (value: unknown) => void;
    error?: string;
    /**
     * Muestra el icono lucide del TIPO de campo junto al label (estilo
     * ClickUp). Opt-in para no alterar las superficies existentes
     * (layout CRM) que ya usan esta fila sin icono.
     */
    showTypeIcon?: boolean;
    /**
     * v0.1.213 — En una lista de tienda, por qué este campo no se puede
     * cambiar aquí (se muestra de sólo lectura, con el motivo). null = libre.
     */
    lockedReason?: string | null;
    /**
     * v0.1.519 — Quien mira no puede escribir el registro (un invitado que sólo
     * ve, un rol de lectura): sólo el valor, sin cajas de «Agregar…» ni lápiz.
     */
    readOnly?: boolean;
    /** v0.1.233 — "Crear" opciones nuevas desde el selector (el portal no puede). */
    allowCreateOptions?: boolean;
    /**
     * v0.1.234 — `property`: la fila de las fichas diseñadas. La etiqueta y el
     * valor se acomodan al ancho REAL de la tarjeta (container query): al lado
     * con lugar, uno arriba del otro en una columna angosta — antes la
     * etiqueta fija de 200px dejaba al valor sin lugar y no se veía. Los
     * selectores van planos (sin caja), como en la tabla.
     */
    variant?: 'row' | 'property';
    /**
     * v0.1.291 — «Ver historial» del campo (con «Restaurar» si se puede
     * escribir). Sólo en la ficha de un registro existente del equipo: ni en
     * el alta ni en el portal.
     */
    history?: { canRestore: boolean; onRestored?: (value: unknown, saved: RecordEntity | null) => void } | null;
    /**
     * H3 — el icono de la cámara para llenar el campo «Código» de la lista
     * (texto o número). El portal del cliente lo apaga (no es del equipo).
     */
    scan?: boolean;
}

/**
 * Fila densa label-izquierda / valor-derecha con edit on-click — estilo
 * Linear / Notion. En modo lectura ocupa ~32-40px verticales. En modo
 * edición se expande para mostrar el input/textarea apropiado al tipo.
 *
 * No hace POST: usa el `onChange` del padre, que acumula cambios y
 * dispara el save vía el botón "Guardar" del header (mismo flujo que
 * `RecordFieldsForm`).
 *
 * Tipos con UI compleja (select, multi_select, checkbox) editan inline
 * sin necesidad de "modo edit" — el control vive permanentemente
 * compacto en la derecha.
 */
export function CompactFieldRow({
    field,
    listId,
    recordId,
    value,
    onChange,
    error,
    showTypeIcon = false,
    lockedReason = null,
    readOnly = false,
    allowCreateOptions = true,
    variant = 'row',
    history = null,
    scan = true,
}: CompactFieldRowProps): JSX.Element {
    const [editing, setEditing] = useState(false);
    const shownError = editing && isUnreadNumber(field.type, value) ? undefined : error;
    const { ref: controlRef, errorId } = useFieldError<HTMLDivElement>(shownError);
    const labelId = `${errorId}-label`;
    // ADR-S128 — quién más está editando este campo (sólo en un registro abierto).
    const presence = useEditPresence(recordId === undefined ? undefined : field.id);
    // v0.1.525 — El cuadro se desmonta en el tick SIGUIENTE: hacerlo en medio
    // del `blur` borraba el punto de partida del Tab y el foco saltaba al
    // principio del panel («Cerrar») en vez de ir al campo que sigue. Con Enter
    // o Esc (el foco sigue aquí) vuelve al valor de este mismo campo.
    const backToValue = useRef(false);
    const stopEditing = (): void => {
        if (controlRef.current?.contains(document.activeElement)) backToValue.current = true;
        window.setTimeout(() => setEditing(false), 0);
    };
    useLayoutEffect(() => {
        if (editing || !backToValue.current) return;
        backToValue.current = false;
        if (document.activeElement === null || document.activeElement === document.body) {
            controlRef.current?.querySelector('button')?.focus({ preventScroll: true });
        }
    }, [editing, controlRef]);
    const property = variant === 'property';
    const TypeIcon = fieldIconOf(field);

    // Tipos que tienen control inline siempre visible (no necesitan
    // "click para editar"). Para user incluimos el UserPicker que
    // tiene su propio popover de búsqueda — sería raro abrirlo solo
    // tras click extra cuando ya es interactivo.
    const isInlineControl =
        field.type === 'checkbox' ||
        field.type === 'select' ||
        field.type === 'multi_select' ||
        field.type === 'user' ||
        // C1 — equipo(s): selector con buscador, como persona.
        field.type === 'team' ||
        // Fechas: el DateCellEditor (calendario + recurrencia, el mismo
        // de la tabla) se abre con UN click — sin modo edición nativo.
        field.type === 'date' ||
        field.type === 'datetime' ||
        // v0.1.158 — la calificación se pone clickeando la estrella.
        field.type === 'rating' ||
        // v0.1.209 — relación: selector de registros con buscador.
        field.type === 'relation' ||
        // Archivos: la lista con sus nombres + subir/arrastrar, siempre a la vista.
        field.type === 'file';

    // Tipos read-only (computed / lookup / rollup): nunca editables. Y en
    // una lista de tienda, lo que se edita en WooCommerce (v0.1.213).
    const isReadOnly = isDerivedFieldType(field.type) || readOnly || lockedReason !== null;

    const baseControl = field.type === 'button' ? (
        // Campo «Botón»: se presiona (el registro lo trae el control).
        <div className="imcrm-flex imcrm-min-h-[24px] imcrm-items-center imcrm-py-0.5">
            <ButtonFieldControl field={field} listId={listId} recordId={recordId} size="md" />
        </div>
    ) : field.type === 'ai' && lockedReason === null && !readOnly ? (
        <AiFieldValue field={field} value={value} listId={listId} recordId={recordId} />
    ) : isReadOnly ? (
        <div
            className="imcrm-flex imcrm-min-h-[24px] imcrm-items-center imcrm-gap-1.5 imcrm-py-0.5 imcrm-text-sm"
            title={lockedReason ?? undefined}
            data-testid={lockedReason ? 'imcrm-field-locked' : undefined}
        >
            <span className="imcrm-min-w-0 imcrm-flex-1">
                <FieldValueDisplay field={field} value={value} />
            </span>
            {lockedReason && <Lock className="imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-text-muted-foreground/60" aria-label={lockedReason} />}
        </div>
    ) : isInlineControl ? (
        <InlineControl field={field} listId={listId} recordId={recordId} value={value} onChange={onChange} allowCreate={allowCreateOptions} flat={property} />
    ) : editing ? (
        <EditingControl
            field={field}
            value={value}
            onChange={onChange}
            onBlur={stopEditing}
        />
    ) : (
        <ReadButton field={field} value={value} property={property} onEdit={() => setEditing(true)} />
    );

    // H3 — la cámara al lado del campo «Código» (texto o número escribible).
    const control =
        scan && !isReadOnly && (field.type === 'text' || field.type === 'number') ? (
            <div className="imcrm-flex imcrm-min-w-0 imcrm-items-start imcrm-gap-1">
                <div className="imcrm-min-w-0 imcrm-flex-1">{baseControl}</div>
                <ScanFieldButton field={field} listId={listId} onValue={(v) => onChange(v)} />
            </div>
        ) : (
            baseControl
        );

    // El historial de un campo es lo que guardó la actividad: sólo los que
    // viven en los datos del registro (no los calculados ni las relaciones).
    const historyButton =
        history && recordId !== undefined && isDataField(field.type) ? (
            <FieldHistoryButton
                listId={listId}
                recordId={recordId}
                field={field}
                currentValue={value}
                canRestore={history.canRestore && !isReadOnly}
                onRestored={history.onRestored}
                // Con mouse flota sobre el final de la etiqueta: su hueco
                // vacío partía nombres cortos («Estima-ción»).
                className={property ? '[@media(hover:hover)]:imcrm-absolute [@media(hover:hover)]:imcrm-right-0 [@media(hover:hover)]:imcrm-top-0 [@media(hover:hover)]:imcrm-bg-accent' : undefined}
            />
        ) : null;

    if (property) {
        return (
            <div className="imcrm-prop" data-prop={field.slug} data-type={field.type}>
                <div className={cn('imcrm-prop-row imcrm-group imcrm-rounded-md imcrm-px-2 imcrm-py-1.5 imcrm-transition-colors hover:imcrm-bg-accent/50', editing && 'imcrm-bg-accent/40', presence.others.length > 0 && 'imcrm-ring-1 imcrm-ring-inset imcrm-ring-primary/40')}>
                    <div className="imcrm-relative imcrm-flex imcrm-min-w-0 imcrm-items-start imcrm-gap-1">
                        <label
                            id={labelId}
                            htmlFor={`field-${field.id}`}
                            className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-1.5 imcrm-pt-[3px] imcrm-text-xs imcrm-text-muted-foreground"
                            title={field.label}
                        >
                            <TypeIcon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground/70" aria-hidden />
                            <span className="imcrm-truncate">{field.label}</span>
                            {field.is_required && <span className="imcrm-text-destructive">*</span>}
                        </label>
                        <PresenceMark people={presence.others} className="imcrm-pt-[3px]" />
                        {historyButton}
                    </div>
                    <div ref={controlRef} {...presence.bind} role="group" aria-labelledby={labelId} className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-1">
                        {control}
                        {shownError !== undefined && <span id={errorId} role="alert" className="imcrm-text-xs imcrm-text-destructive">{shownError}</span>}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div
            className={cn(
                // v0.1.258 — bajo 640px la etiqueta va ARRIBA del valor: al
                // lado le dejaba al control ~160px y los selects y el
                // selector de persona se partían en dos renglones.
                'imcrm-group imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-py-2 imcrm-px-3 imcrm-border-b imcrm-border-border/60 last:imcrm-border-b-0',
                'sm:imcrm-flex-row sm:imcrm-items-start sm:imcrm-gap-3',
                'hover:imcrm-bg-accent/30 imcrm-transition-colors',
                editing && 'imcrm-bg-accent/20',
                presence.others.length > 0 && 'imcrm-rounded-md imcrm-ring-1 imcrm-ring-inset imcrm-ring-primary/40',
            )}
        >
            <div
                className={cn(
                    'imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1',
                    // Con icono de tipo (drawer/página, estilo ClickUp) el
                    // label ocupa ~200px; sin icono (layout CRM) queda 120px.
                    // v0.1.252 — en el celular el label se achica para que el
                    // control tenga lugar (antes los selects se aplastaban).
                    showTypeIcon ? 'imcrm-w-full sm:imcrm-w-[200px]' : 'imcrm-w-full sm:imcrm-w-[120px]',
                    'imcrm-pt-0 sm:imcrm-pt-0.5',
                )}
            >
                <label
                    id={labelId}
                    htmlFor={`field-${field.id}`}
                    className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground sm:imcrm-pt-0.5"
                >
                    {showTypeIcon && (
                        <TypeIcon
                            className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-text-muted-foreground/70"
                            aria-hidden
                        />
                    )}
                    <span className="imcrm-truncate">{field.label}</span>
                    {field.is_required && <span className="imcrm-text-destructive">*</span>}
                </label>
                <PresenceMark people={presence.others} />
                {historyButton}
            </div>

            <div ref={controlRef} {...presence.bind} role="group" aria-labelledby={labelId} className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                {control}
                {shownError !== undefined && (
                    <span id={errorId} role="alert" className="imcrm-text-xs imcrm-text-destructive">{shownError}</span>
                )}
            </div>
        </div>
    );
}

// ─── Edit-mode controls (click para activar) ──────────────────────────

function EditingControl({
    field,
    value,
    onChange,
    onBlur,
}: {
    field: FieldEntity;
    value: unknown;
    onChange: (v: unknown) => void;
    onBlur: () => void;
}): JSX.Element {
    const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
    useEffect(() => {
        ref.current?.focus();
        if (ref.current instanceof HTMLInputElement) {
            ref.current.select();
        }
    }, []);

    const handleKey = (e: React.KeyboardEvent): void => {
        if (e.key === 'Escape' || (e.key === 'Enter' && field.type !== 'long_text')) {
            e.preventDefault();
            onBlur();
        }
    };

    const id = `field-${field.id}`;

    switch (field.type) {
        case 'long_text':
            return (
                <Textarea
                    id={id}
                    ref={ref as React.Ref<HTMLTextAreaElement>}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={handleKey}
                    rows={4}
                    className="imcrm-text-sm"
                />
            );
        // date/datetime no llegan aquí: son inline controls (DateCellEditor).
        case 'number':
        case 'currency':
        case 'percent':
            // v0.1.525 — con el formato de la empresa. Lo que no se entiende queda
            // a la vista con su aviso (la fila no se cierra) y viaja tal cual: el
            // servidor lo rechaza en vez de guardar el número de antes.
            return (
                <NumberInput
                    id={id}
                    ref={ref as React.Ref<HTMLInputElement>}
                    value={value}
                    onChange={onChange}
                    onInvalid={onChange}
                    onDone={onBlur}
                    className="imcrm-h-8 imcrm-text-sm"
                />
            );
        case 'duration':
            return (
                <DurationControl
                    ref={ref as React.Ref<HTMLInputElement>}
                    value={typeof value === 'number' ? value : null}
                    format={(field.config as { format?: 'hm' | 'clock' }).format}
                    onCommit={(next) => {
                        onChange(next);
                        onBlur();
                    }}
                    onCancel={onBlur}
                    ariaLabel={field.label}
                    className="imcrm-h-8"
                />
            );
        case 'phone':
            return (
                <PhoneControl
                    ref={ref as React.Ref<HTMLInputElement>}
                    value={typeof value === 'string' ? value : null}
                    config={field.config}
                    ariaLabel={field.label}
                    onChange={onChange}
                    onBlur={onBlur}
                    onKeyDown={handleKey}
                />
            );
        case 'email':
            return (
                <Input
                    id={id}
                    ref={ref as React.Ref<HTMLInputElement>}
                    type="email"
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={handleKey}
                    className="imcrm-h-8 imcrm-text-sm"
                />
            );
        case 'url':
            return (
                <Input
                    id={id}
                    ref={ref as React.Ref<HTMLInputElement>}
                    type="url"
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={handleKey}
                    className="imcrm-h-8 imcrm-text-sm"
                />
            );
        default:
            return (
                <Input
                    id={id}
                    ref={ref as React.Ref<HTMLInputElement>}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={handleKey}
                    className="imcrm-h-8 imcrm-text-sm"
                />
            );
    }
}

// ─── Inline controls (siempre visibles, no necesitan click) ────────────

function InlineControl({
    field,
    listId,
    recordId,
    value,
    onChange,
    allowCreate = true,
    flat = false,
}: {
    field: FieldEntity;
    listId: number | string;
    recordId?: number;
    value: unknown;
    onChange: (v: unknown) => void;
    allowCreate?: boolean;
    /** Sin caja de input (las fichas diseñadas). */
    flat?: boolean;
}): JSX.Element {
    const id = `field-${field.id}`;

    if (field.type === 'date' || field.type === 'datetime') {
        // El MISMO editor de la tabla (calendario visual + atajos +
        // recurrencia si el record existe). onChange acumula en el draft
        // del padre; el guardado sigue el flujo normal del form.
        return (
            <DateCellEditor
                listId={Number(listId)}
                recordId={recordId}
                field={field}
                value={typeof value === 'string' ? value : null}
                onCommit={(next) => onChange(next)}
            >
                <button
                    type="button"
                    className={cn(
                        'imcrm-inline-flex imcrm-min-h-[24px] imcrm-w-full imcrm-items-center imcrm-rounded imcrm-py-0.5 imcrm-text-left imcrm-text-sm hover:imcrm-bg-accent/40',
                        // Vacía, la misma caja que el resto de los campos (antes un «—» suelto).
                        isEmptyValue(value) && 'imcrm-border imcrm-border-dashed imcrm-border-input imcrm-px-2 hover:imcrm-border-primary/50',
                    )}
                    data-empty-box={isEmptyValue(value) ? '' : undefined}
                    aria-label={isEmptyValue(value) ? `${__('Agregar')} ${field.label}` : undefined}
                    title={__('Editar fecha y recurrencia')}
                >
                    {isEmptyValue(value) ? <span className="imcrm-text-muted-foreground">{__('Agregar…')}</span> : <FieldValueDisplay field={field} value={value} />}
                </button>
            </DateCellEditor>
        );
    }

    if (field.type === 'rating') {
        const cfg = field.config as { max?: number; icon?: RatingIcon };
        return (
            <span className="imcrm-inline-flex imcrm-min-h-[24px] imcrm-items-center">
                <RatingControl
                    value={typeof value === 'number' ? value : null}
                    max={cfg.max}
                    icon={cfg.icon}
                    size="md"
                    onChange={(next) => onChange(next)}
                />
            </span>
        );
    }

    if (field.type === 'file') {
        return <FileFieldControl id={id} value={value} onChange={onChange} maxFiles={maxFilesOf(field.config)} onlyImages={fileFieldOnlyImages(field.config)} compact />;
    }

    if (field.type === 'relation') {
        return <RelationPicker id={id} field={field} value={value} onChange={(ids) => onChange(ids)} variant={flat ? 'cell' : 'default'} wrap={flat} />;
    }

    if (field.type === 'team') {
        return (
            <TeamPicker
                value={teamIdsOf(value)}
                multiple={(field.config as { multiple?: unknown }).multiple === true}
                onChange={(ids) => onChange(ids)}
                compact
                variant={flat ? 'flat' : 'default'}
            />
        );
    }

    if (field.type === 'user') {
        const userId = typeof value === 'number' ? value : value ? Number(value) : null;
        return (
            <UserPicker
                value={userId}
                onChange={(next) => onChange(next)}
                compact
                flat={flat}
                showAssignMe
            />
        );
    }

    if (field.type === 'checkbox') {
        return (
            <label
                htmlFor={id}
                className="imcrm-inline-flex imcrm-cursor-pointer imcrm-items-center imcrm-gap-2 imcrm-py-0.5"
            >
                <input
                    id={id}
                    type="checkbox"
                    checked={isCheckedValue(value)}
                    onChange={(e) => onChange(e.target.checked)}
                    className="imcrm-h-4 imcrm-w-4 imcrm-rounded imcrm-border-input"
                />
                <span className="imcrm-text-sm imcrm-text-muted-foreground">
                    {value ? __('Sí') : __('No')}
                </span>
            </label>
        );
    }

    if (field.type === 'select') {
        return (
            <OptionPicker
                field={field}
                listId={listId}
                allowCreate={allowCreate}
                mode="single"
                value={typeof value === 'string' ? value : null}
                onChange={(v) => onChange(v ?? null)}
                compact
                variant={flat ? 'cell' : 'default'}
                wrap={flat}
            />
        );
    }

    if (field.type === 'multi_select') {
        return (
            <OptionPicker
                field={field}
                listId={listId}
                allowCreate={allowCreate}
                mode="multi"
                value={Array.isArray(value) ? value.map(String) : []}
                onChange={(v) => onChange(Array.isArray(v) ? v : [])}
                compact
                variant={flat ? 'cell' : 'default'}
                wrap={flat}
            />
        );
    }

    return <span>{String(value)}</span>;
}

// ─── Lectura con click para editar ──────────────────────────────────────

function isEmptyValue(value: unknown): boolean {
    return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * El destino de un valor "enlazable" (correo, web, teléfono). Va en un icono
 * APARTE del botón de editar: con el enlace adentro del botón, tocar un correo
 * en el teléfono abría la app de mail en vez de dejar corregirlo.
 */
function linkOf(field: FieldEntity, value: unknown): { href: string; text: string; icon: typeof Mail; label: string; external: boolean } | null {
    if (typeof value !== 'string' || value.trim() === '') return null;
    const v = value.trim();
    if (field.type === 'email') return { href: `mailto:${v}`, text: v, icon: Mail, label: __('Escribir un correo'), external: false };
    // Una URL que se muestra como imagen (miniatura de producto) sigue igual.
    if (field.type === 'url' && !isImageUrlField(field.config)) {
        const href = /^https?:\/\//i.test(v) ? v : `https://${v}`;
        return { href, text: v.replace(/^https?:\/\//i, '').replace(/\/$/, ''), icon: ExternalLink, label: __('Abrir el enlace'), external: true };
    }
    if (field.type === 'phone') {
        const text = formatPhone(v);
        return { href: `tel:${v.replace(/[^+\d]/g, '')}`, text: text === '' ? v : text, icon: Phone, label: __('Llamar'), external: false };
    }
    return null;
}

function ReadButton({
    field,
    value,
    property,
    onEdit,
}: {
    field: FieldEntity;
    value: unknown;
    property: boolean;
    onEdit: () => void;
}): JSX.Element {
    const empty = isEmptyValue(value);
    const link = empty ? null : linkOf(field, value);
    return (
        <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-1">
            <button
                type="button"
                onClick={onEdit}
                aria-label={empty ? `${__('Agregar')} ${field.label}` : undefined}
                title={empty ? undefined : `${__('Editar')} ${field.label}`}
                className={cn(
                    'imcrm-inline-flex imcrm-min-h-[24px] imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-rounded imcrm-py-0.5 imcrm-text-left imcrm-text-sm',
                    'imcrm-text-foreground',
                    // Vacío: que se note que ahí se escribe (antes era un «—» mudo).
                    empty && 'imcrm-border imcrm-border-dashed imcrm-border-input imcrm-px-2 hover:imcrm-border-primary/50',
                )}
                data-empty-box={empty ? '' : undefined}
            >
                <span
                    className={cn(
                        'imcrm-min-w-0 imcrm-flex-1',
                        // Un texto largo se lee entero en la ficha; el resto, en una línea.
                        property && field.type === 'long_text' ? 'imcrm-whitespace-pre-wrap imcrm-break-words' : 'imcrm-truncate',
                    )}
                >
                    {empty ? (
                        <span className="imcrm-text-muted-foreground">{__('Agregar…')}</span>
                    ) : link ? (
                        <span className="imcrm-truncate">{link.text}</span>
                    ) : (
                        <FieldValueDisplay field={field} value={value} />
                    )}
                </span>
                <Pencil
                    className={cn(
                        'imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-text-muted-foreground',
                        // En táctil no hay hover: el lápiz se ve siempre (tenue).
                        'imcrm-opacity-0 group-hover:imcrm-opacity-60 [@media(hover:none)]:imcrm-opacity-50 imcrm-transition-opacity',
                    )}
                    aria-hidden
                />
            </button>
            {link && (
                <a
                    href={link.href}
                    target={link.external ? '_blank' : undefined}
                    rel={link.external ? 'noreferrer' : undefined}
                    title={link.label}
                    aria-label={link.label}
                    onClick={(e) => e.stopPropagation()}
                    className="imcrm-tap imcrm-inline-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-primary hover:imcrm-bg-accent"
                >
                    <link.icon className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                </a>
            )}
        </span>
    );
}
