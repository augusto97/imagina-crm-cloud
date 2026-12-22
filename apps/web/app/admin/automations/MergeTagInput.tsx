import { useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Plus, Search, Sparkles } from 'lucide-react';
import { APPROVAL_MERGE_TAGS, BOOKING_MERGE_TAGS, COMMENT_VARIABLES, FILE_VARIABLES, EMAIL_MERGE_TAGS, MEETING_MERGE_TAGS, PAYMENT_MERGE_TAGS, SIGNATURE_MERGE_TAGS, SLA_MERGE_TAGS, SUBSCRIPTION_MERGE_TAGS, WHATS_ACTION_MERGE_TAGS, WHATS_EVENT_MERGE_TAGS, WHATSAPP_MERGE_TAGS } from '@imagina-base/shared';

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { __, _n, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { AutomationFlowContext, StepVariablesContext } from './flowContext';
import { useAutomationListId } from './config-editors';
import { useEditLinkForms } from '../forms/useForms';
import { unknownVariables } from './unknownVariables';

interface MergeTagInputProps {
    value: string;
    onChange: (next: string) => void;
    fields: FieldEntity[];
    /** rows > 0 → renderea como Textarea. */
    rows?: number;
    /**
     * v0.1.156 — el textarea CRECE con el contenido (hasta un tope) y se puede
     * arrastrar. Un mensaje largo con variables (el cuerpo de un WhatsApp, una
     * nota) en un renglón de 32px es inusable: no se ve lo que se escribió.
     */
    autoGrow?: boolean;
    placeholder?: string;
    /** Botón "+ Agregar firma" debajo (solo en body de email). */
    showSignatureButton?: boolean;
    /** Llamado cuando el usuario click "+ Agregar firma". El padre
     * resuelve la firma async (vía useEmailSignature) y la inserta
     * llamando al ref expuesto. Si no se pasa, el botón no se muestra. */
    onInsertSignature?: () => string | Promise<string>;
    /** Otros HTML props que el input/textarea acepta. */
    className?: string;
    'aria-label'?: string;
    /** v0.1.266 — dónde se usa (un documento PDF no tiene «valor anterior» ni cobro). */
    tagContext?: MergeTagContext;
    /** v0.1.266 — variables propias del lugar (las filas de totales de un documento). */
    extraTags?: MergeTagSection[];
}

export type MergeTagContext = 'automation' | 'document';
export interface MergeTagSection {
    title: string;
    items: Array<{ tag: string; label: string; hint?: string }>;
}

/** v0.1.402 — Las variables `{{whatsapp.x}}` del mensaje que llegó y de los avisos de Whats, sin repetirse. */
const WHATSAPP_ALL_TAGS = [...WHATSAPP_MERGE_TAGS, ...WHATS_EVENT_MERGE_TAGS.filter((t) => !WHATSAPP_MERGE_TAGS.some((w) => w.tag === t.tag))];

/**
 * Input/Textarea con un picker visual de merge tags estilo ClickUp.
 *
 * - Chips abajo con los primeros ~5 campos (slug = etiqueta) — click
 *   inserta `{{slug}}` en la posición del cursor.
 * - Botón "+ N" abre un popover searchable con TODOS los tags
 *   organizados en secciones: "Campos" (slugs de la lista) y
 *   "Sistema" (`record.id`, timestamps, `date.now`, `user.email`,
 *   `signature`).
 * - Botón "+ Agregar firma" opcional (solo body de email) — inserta
 *   la firma del usuario en HTML.
 *
 * El cursor se preserva: al insertar, posicionamos el caret al final
 * del tag insertado.
 */
/** Tope del crecimiento automático: pasado eso, scrollea dentro del textarea. */
const MAX_AUTO_GROW_PX = 320;

export function MergeTagInput({
    value,
    onChange,
    fields,
    rows,
    autoGrow = false,
    placeholder,
    showSignatureButton = false,
    onInsertSignature,
    className,
    tagContext,
    extraTags,
    ...rest
}: MergeTagInputProps): JSX.Element {
    const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
    // Auto-alto: se recalcula en cada cambio de valor (y al montar, para que
    // un valor ya guardado se vea entero al abrir la automatización).
    useEffect(() => {
        const el = inputRef.current;
        if (!autoGrow || !el || !(el instanceof HTMLTextAreaElement)) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, MAX_AUTO_GROW_PX)}px`;
    }, [autoGrow, value]);
    const [pendingSelection, setPendingSelection] = useState<number | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);

    // Reaplicar la selección DESPUÉS del re-render que sigue al onChange
    // — si la pones síncrona, React resetea el caret al final.
    useEffect(() => {
        if (pendingSelection !== null && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.setSelectionRange(pendingSelection, pendingSelection);
            setPendingSelection(null);
        }
    }, [pendingSelection, value]);

    const insert = (text: string): void => {
        const el = inputRef.current;
        const start = el?.selectionStart ?? value.length;
        const end = el?.selectionEnd ?? start;
        const next = value.slice(0, start) + text + value.slice(end);
        onChange(next);
        setPendingSelection(start + text.length);
    };

    const insertTag = (tag: string): void => {
        insert(`{{${tag}}}`);
    };

    const handleSignatureClick = async (): Promise<void> => {
        if (!onInsertSignature) return;
        const sig = await onInsertSignature();
        if (typeof sig === 'string' && sig !== '') {
            insert((value.endsWith('\n') ? '' : '\n\n') + sig);
        }
    };

    // v0.1.520 — en una automatización, avisa de una variable que no existe.
    const flow = useContext(AutomationFlowContext);
    const stepVars = useContext(StepVariablesContext);
    const unknown =
        flow && (tagContext ?? 'automation') === 'automation' && fields.length > 0
            ? unknownVariables(value, [...fields.map((f) => f.slug), ...[...stepVars, ...(extraTags ?? [])].flatMap((s) => s.items.map((i) => i.tag))], flow.triggerType)
            : [];

    const filterableFields = fields.filter((f) => f.type !== 'relation');
    const inlineCount = 5; // chips visibles abajo
    const inlineFields = filterableFields.slice(0, inlineCount);
    const overflow = filterableFields.length - inlineCount;

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            {rows && rows > 0 ? (
                <Textarea
                    ref={inputRef as React.Ref<HTMLTextAreaElement>}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    rows={rows}
                    placeholder={placeholder}
                    className={cn(autoGrow && 'imcrm-resize-y imcrm-overflow-hidden', className)}
                    {...rest}
                />
            ) : (
                <Input
                    ref={inputRef as React.Ref<HTMLInputElement>}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className={className}
                    {...rest}
                />
            )}

            {unknown.length > 0 && (
                <p className="imcrm-m-0 imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" role="status" data-testid="merge-tag-unknown">
                    <AlertTriangle className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                    {sprintf(
                        /* translators: %s: nombres de variables */
                        _n('%s no es un campo de esta lista: va a salir vacío.', '%s no son campos de esta lista: van a salir vacíos.', unknown.length),
                        unknown.map((u) => `{{${u}}}`).join(', '),
                    )}
                </p>
            )}

            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1">
                <span className="imcrm-text-[10px] imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                    {__('Campos')}
                </span>
                {inlineFields.map((f) => (
                    <TagChip key={f.id} label={f.label} onClick={() => insertTag(f.slug)} />
                ))}
                {/* v0.1.178 — el picker se ofrece SIEMPRE: además de los campos
                    que no entraron en los chips, trae las etiquetas de las
                    opciones, los valores anteriores y los tags de sistema, que
                    antes eran inalcanzables en una lista de 5 campos o menos. */}
                <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            data-testid="merge-tag-picker"
                            className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-card/50 imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-text-muted-foreground hover:imcrm-border-primary/40 hover:imcrm-text-foreground"
                        >
                            <Plus className="imcrm-h-3 imcrm-w-3" />
                            {overflow > 0 ? `+${overflow}` : __('Más variables')}
                            <ChevronDown className="imcrm-h-3 imcrm-w-3" />
                        </button>
                    </PopoverTrigger>
                        <PopoverContent className="imcrm-w-[360px] imcrm-p-0" align="start">
                            <MergeTagPicker
                                fields={filterableFields}
                                context={tagContext}
                                extra={extraTags}
                                onPick={(tag) => {
                                    insertTag(tag);
                                    setPickerOpen(false);
                                }}
                            />
                        </PopoverContent>
                    </Popover>

                {showSignatureButton && onInsertSignature && (
                    <button
                        type="button"
                        onClick={() => void handleSignatureClick()}
                        className="imcrm-ml-auto imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-primary/30 imcrm-bg-primary/5 imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-text-primary hover:imcrm-bg-primary/10"
                    >
                        <Sparkles className="imcrm-h-3 imcrm-w-3" />
                        {__('Agregar firma')}
                    </button>
                )}
            </div>
        </div>
    );
}

function TagChip({ label, onClick }: { label: string; onClick: () => void }): JSX.Element {
    return (
        <button
            type="button"
            onClick={onClick}
            className="imcrm-rounded-md imcrm-border imcrm-border-primary/30 imcrm-bg-primary/10 imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary hover:imcrm-bg-primary/20"
        >
            {label}
        </button>
    );
}

interface MergeTagPickerProps {
    fields: FieldEntity[];
    onPick: (tag: string) => void;
    context?: MergeTagContext;
    extra?: MergeTagSection[];
}

const NUMBER_TYPES = new Set(['number', 'currency', 'percent', 'rollup', 'computed']);
const DATE_TYPES = new Set(['date', 'datetime']);

export function MergeTagPicker({ fields, onPick, context = 'automation', extra: extraProp = [] }: MergeTagPickerProps): JSX.Element {
    const [search, setSearch] = useState('');
    // v0.1.288 — en una automatización, cada paso suma lo que existe en ese
    // punto del flujo: el vinculado de un bucle y las respuestas de los
    // webhooks anteriores (con las rutas de una respuesta real, si la hay).
    const stepVars = useContext(StepVariablesContext);
    // D2/E5 — el correo que llegó y la alerta del SLA sólo existen con su disparador.
    const flowTrigger = useContext(AutomationFlowContext)?.triggerType;
    const helpdeskVars: MergeTagSection[] =
        context !== 'automation'
            ? []
            : flowTrigger === 'email_received'
              ? [{ title: __('Correo recibido'), items: EMAIL_MERGE_TAGS.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` })) }]
              : flowTrigger === 'sla_alert'
                ? [{ title: __('SLA del ticket'), items: SLA_MERGE_TAGS.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` })) }]
                : flowTrigger === 'comment_added'
                  ? [{ title: __('Comentario'), items: COMMENT_VARIABLES.map((v) => ({ tag: `comentario.${v.key}`, label: __(v.label), hint: `{{comentario.${v.key}}}` })) }]
                  : flowTrigger === 'signature_event'
                    ? [{ title: __('Firma'), items: SIGNATURE_MERGE_TAGS.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` })) }]
                    : flowTrigger === 'file_added'
                      ? [{ title: __('Archivo subido'), items: FILE_VARIABLES.map((v) => ({ tag: `archivo.${v.key}`, label: __(v.label), hint: `{{archivo.${v.key}}}` })) }]
                      : [];
    const extra = context === 'automation' ? [...stepVars, ...helpdeskVars, ...extraProp] : extraProp;
    // v0.1.360 — el enlace para que la persona actualice su registro con un formulario.
    const automationListId = useAutomationListId();
    const editForms = useEditLinkForms(context === 'automation' ? automationListId : undefined);

    const matches = (s: string): boolean =>
        search === '' || s.toLowerCase().includes(search.toLowerCase());

    const visibleFields = fields.filter((f) => matches(f.label) || matches(f.slug));

    // "Valor anterior": el valor que tenía el campo ANTES del cambio que
    // disparó el trigger (solo triggers de actualización). Clave para
    // facturación recurrente: {{before.proximo_cobro}} = el período que
    // acaba de vencer, antes de que la recurrencia ruede la fecha.
    const visibleBefore = fields.filter(
        (f) => matches(`before.${f.slug}`) || matches(f.label) || matches(__('Valor anterior')),
    );

    // v0.1.178 — "Etiqueta": `{{campo|label}}` devuelve el TEXTO legible de
    // la opción (Gestión sitio web) en vez del value interno
    // (gestion_sitio_web). Para un correo o un WhatsApp casi siempre se
    // quiere la etiqueta; el value queda para integraciones y para escribir
    // en un select de otra lista. Sólo tiene sentido en campos con opciones.
    const labelable = fields.filter((f) => f.type === 'select' || f.type === 'multi_select' || f.type === 'checkbox');
    const visibleLabels = labelable.filter(
        (f) => matches(`${f.slug}|label`) || matches(f.label) || matches(__('Etiqueta')),
    );

    const systemTags: Array<{ tag: string; label: string; hint?: string }> = [
        { tag: 'record.id', label: __('ID del registro'), hint: '#42' },
        { tag: 'date.now', label: __('Fecha y hora del disparo'), hint: 'AAAA-MM-DD HH:MM:SS (UTC)' },
        { tag: 'date.today', label: __('Fecha de hoy'), hint: 'AAAA-MM-DD' },
        // v0.1.344 — el enlace a la ficha y la imagen de su código QR.
        { tag: 'registro.enlace', label: __('Enlace a la ficha del registro'), hint: 'https://…/lists/…/records/42' },
        { tag: 'registro.qr', label: __('Código QR del registro (imagen)'), hint: __('Para un bloque Imagen o el encabezado de WhatsApp') },
        ...(editForms.data ?? []).map((f) => ({
            tag: `formulario.${f.id}.enlace`,
            label: __('Enlace para actualizar con «%s»').replace('%s', f.title),
            hint: __('Abre el formulario con sus datos; al enviarlo, actualiza este registro'),
        })),
    ];
    const visibleSystem = systemTags.filter((t) => matches(t.label) || matches(t.tag));

    // v0.1.266 — montos en palabras y fechas largas (cuentas de cobro, recibos):
    // {{valor|pesos}} → "un millón quinientos mil pesos", {{fecha|larga}} →
    // "8 de octubre de 2026". Encadenables con |mayusculas.
    const wordItems = [
        ...fields
            .filter((f) => NUMBER_TYPES.has(f.type))
            .map((f) => ({ tag: `${f.slug}|pesos`, label: `${f.label} · ${__('en letras')}`, hint: __('un millón quinientos mil pesos') })),
        ...fields
            .filter((f) => DATE_TYPES.has(f.type))
            .map((f) => ({ tag: `${f.slug}|larga`, label: `${f.label} · ${__('fecha larga')}`, hint: __('8 de octubre de 2026') })),
        { tag: 'date.today|larga', label: __('Hoy · fecha larga'), hint: __('8 de octubre de 2026') },
    ].filter((t) => matches(t.label) || matches(t.tag) || matches(__('letras')));
    // Un campo Persona guarda el id: `.email` / `.nombre` lo hacen útil en un
    // correo («Para: {{responsable.email}}»). Sólo en automatizaciones.
    const personItems =
        context === 'automation'
            ? fields
                  .filter((f) => f.type === 'user')
                  .flatMap((f) => [
                      { tag: `${f.slug}.email`, label: `${f.label} · ${__('email')}`, hint: `{{${f.slug}.email}}` },
                      { tag: `${f.slug}.nombre`, label: `${f.label} · ${__('nombre')}`, hint: `{{${f.slug}.nombre}}` },
                  ])
                  .filter((t) => matches(t.label) || matches(t.tag) || matches(__('Persona')))
                  // C1 — un campo «Equipo» guarda ids: `.nombre` da sus nombres.
                  .concat(
                      fields
                          .filter((f) => f.type === 'team')
                          .map((f) => ({ tag: `${f.slug}.nombre`, label: `${f.label} · ${__('nombre del equipo')}`, hint: `{{${f.slug}.nombre}}` }))
                          .filter((t) => matches(t.label) || matches(t.tag) || matches(__('Equipo'))),
                  )
            : [];
    // Con el formato regional de la empresa (separadores, orden de la fecha,
    // su zona horaria). Sin modificador la variable sale cruda: 1250000,
    // 2026-10-21T19:30:00Z — lo que espera otro sistema, no una persona.
    const formatItems =
        context === 'automation'
            ? [
                  ...fields
                      .filter((f) => f.type === 'currency')
                      .map((f) => ({ tag: `${f.slug}|moneda`, label: `${f.label} · ${__('moneda')}`, hint: 'COP 1.250.000' })),
                  ...fields
                      .filter((f) => f.type === 'number' || f.type === 'percent' || f.type === 'rollup' || f.type === 'computed')
                      .map((f) => ({ tag: `${f.slug}|numero`, label: `${f.label} · ${__('número')}`, hint: '1.250.000' })),
                  ...fields
                      .filter((f) => f.type === 'date' || f.type === 'datetime')
                      .map((f) => ({ tag: `${f.slug}|fecha`, label: `${f.label} · ${__('fecha')}`, hint: '21/10/2026' })),
                  ...fields
                      .filter((f) => f.type === 'datetime')
                      .map((f) => ({ tag: `${f.slug}|fechahora`, label: `${f.label} · ${__('fecha y hora')}`, hint: '21/10/2026 14:30' })),
                  { tag: 'date.now|fechahora', label: __('Ahora · fecha y hora'), hint: '21/10/2026 14:30' },
                  // v0.1.344 — el QR de un código (SKU, boleta) como imagen.
                  ...fields
                      .filter((f) => f.type === 'text' || f.type === 'autonumber' || f.type === 'number')
                      .map((f) => ({ tag: `${f.slug}|qr`, label: `${f.label} · ${__('código QR (imagen)')}`, hint: __('Imagen PNG del QR') })),
              ].filter((t) => matches(t.label) || matches(t.tag) || matches(__('formato')) || matches('qr'))
            : [];
    const extraSections = extra
        .map((sec) => ({ ...sec, items: sec.items.filter((t) => matches(t.label) || matches(t.tag)) }))
        .filter((sec) => sec.items.length > 0);
    // v0.1.266 — el último PDF generado en la automatización (para un WhatsApp).
    const pdfTags =
        context === 'automation'
            ? [
                  { tag: 'pdf.link', label: __('Enlace al PDF generado'), hint: __('vale 30 días') },
                  { tag: 'pdf.nombre', label: __('Nombre del PDF generado') },
                  { tag: 'pdf.numero', label: __('Número del PDF generado'), hint: __('si la plantilla numera') },
              ].filter((t) => matches(t.label) || matches(t.tag) || matches('pdf'))
            : [];

    // v0.1.275 — el formulario que creó el registro (trigger «Cuando se
    // envía un formulario»).
    const formTags =
        context === 'automation'
            ? [
                  { tag: 'formulario.nombre', label: __('Nombre del formulario'), hint: __('el que llenaron') },
                  // v0.1.386 — su título y de dónde llegó.
                  { tag: 'formulario.titulo', label: __('Título del formulario'), hint: __('el que ve quien responde') },
                  { tag: 'formulario.pagina', label: __('Página desde donde se envió'), hint: __('la dirección') },
                  { tag: 'formulario.llego_desde', label: __('Sitio desde donde llegó'), hint: __('el anterior') },
                  { tag: 'formulario.utm_campaign', label: __('Campaña (utm_campaign)') },
                  { tag: 'formulario.utm_source', label: __('Origen de la campaña (utm_source)') },
              ].filter(
                  (t) => matches(t.label) || matches(t.tag) || matches(__('Formulario')),
              )
            : [];
    // A9 — el checklist que quedó completo (trigger «Cuando se completa un checklist»).
    const checklistTags =
        context === 'automation'
            ? [
                  { tag: 'checklist.nombre', label: __('Checklist completado'), hint: __('su nombre') },
                  { tag: 'checklist.items', label: __('Ítems del checklist'), hint: __('cuántos tenía') },
              ].filter((t) => matches(t.label) || matches(t.tag) || matches(__('Checklist')))
            : [];
    // Campo «Botón» (trigger «Al presionar el botón»).
    const buttonTags =
        context === 'automation'
            ? [
                  { tag: 'boton.nombre', label: __('Botón presionado'), hint: __('su texto') },
                  { tag: 'boton.persona', label: __('Quién presionó el botón'), hint: __('su nombre') },
                  { tag: 'boton.email', label: __('Correo de quien presionó'), hint: __('para responderle') },
              ].filter((t) => matches(t.label) || matches(t.tag) || matches(__('Botón')))
            : [];

    // v0.1.251 — el cobro en contexto: el link que creó «Crear link de pago»
    // en una acción anterior, o el pago recién recibido (trigger «Cuando se
    // recibe un pago»).
    const visiblePayment = PAYMENT_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Cobro')));
    // v0.1.367 — la suscripción (disparador «Cuando cambia una suscripción» o
    // la que creó «Crear suscripción» en una acción anterior).
    const visibleSubscription = SUBSCRIPTION_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Suscripción')));
    // v0.1.366 — la reunión que creó o cambió una acción de calendario anterior.
    const visibleMeeting = MEETING_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Reunión')));
    // v0.1.401 — lo que dejó una acción de Whats anterior (el contacto, el mensaje, el flujo).
    const visibleWhatsOut = WHATS_ACTION_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Whats')));
    // D3 — el mensaje de WhatsApp que llegó (trigger «Cuando llega un mensaje de WhatsApp»).
    // v0.1.402 — y lo que trae un aviso de Whats («Cuando pasa algo en Whats»).
    const visibleWhatsapp = WHATSAPP_ALL_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('WhatsApp')));
    // C5 — la aprobación en contexto (disparador, «Pedir» o «Esperar aprobación»).
    const visibleApproval = APPROVAL_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Aprobación')));
    // D5 — la cita (disparador «Cuando se agenda, reprograma o cancela una cita»).
    const visibleBooking = BOOKING_MERGE_TAGS.filter((t) => matches(t.label) || matches(t.tag) || matches(__('Cita')));

    return (
        <div className="imcrm-flex imcrm-flex-col">
            <div className="imcrm-relative imcrm-border-b imcrm-border-border">
                <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-2 imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground" />
                <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={__('Escribe para buscar')}
                    className="imcrm-h-9 imcrm-w-full imcrm-bg-transparent imcrm-pl-8 imcrm-pr-2 imcrm-text-sm focus-visible:imcrm-outline-none"
                    autoFocus
                />
            </div>

            <div className="imcrm-max-h-[300px] imcrm-overflow-y-auto imcrm-p-2">
                {visibleFields.length > 0 && (
                    <Section
                        title={__('Campos')}
                        items={visibleFields.map((f) => ({
                            tag: f.slug,
                            label: f.label,
                            hint: f.slug,
                        }))}
                        onPick={onPick}
                    />
                )}
                {visibleLabels.length > 0 && (
                    <Section
                        title={__('Etiqueta de la opción (texto legible)')}
                        items={visibleLabels.map((f) => ({
                            tag: `${f.slug}|label`,
                            label: `${f.label} · ${__('etiqueta')}`,
                            hint: `{{${f.slug}|label}} → ${__('la etiqueta de la opción, no su valor interno')}`,
                        }))}
                        onPick={onPick}
                    />
                )}
                {personItems.length > 0 && (
                    <Section title={__('Persona (correo y nombre)')} items={personItems} onPick={onPick} />
                )}
                {formatItems.length > 0 && (
                    <Section title={__('Con el formato de la empresa')} items={formatItems} onPick={onPick} />
                )}
                {extraSections.map((sec) => (
                    <Section key={sec.title} title={sec.title} items={sec.items} onPick={onPick} />
                ))}
                {wordItems.length > 0 && (
                    <Section title={__('En palabras y fechas largas')} items={wordItems} onPick={onPick} />
                )}
                {pdfTags.length > 0 && <Section title={__('Último PDF generado')} items={pdfTags} onPick={onPick} />}
                {formTags.length > 0 && <Section title={__('Formulario')} items={formTags} onPick={onPick} />}
                {buttonTags.length > 0 && <Section title={__('Botón')} items={buttonTags} onPick={onPick} />}
                {checklistTags.length > 0 && <Section title={__('Checklist')} items={checklistTags} onPick={onPick} />}
                {context === 'automation' && visibleBefore.length > 0 && (
                    <Section
                        title={__('Valor anterior (antes del cambio)')}
                        items={visibleBefore.map((f) => ({
                            tag: `before.${f.slug}`,
                            label: f.label,
                            hint: `before.${f.slug}`,
                        }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visiblePayment.length > 0 && (
                    <Section
                        title={__('Cobro (link de pago / pago recibido)')}
                        items={visiblePayment.map((t) => ({ tag: t.tag, label: t.label, hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleSubscription.length > 0 && (
                    <Section
                        title={__('Suscripción (débito automático)')}
                        items={visibleSubscription.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleMeeting.length > 0 && (
                    <Section
                        title={__('Reunión (la que creó una acción anterior)')}
                        items={visibleMeeting.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleWhatsOut.length > 0 && (
                    <Section
                        title={__('Whats (lo que dejó una acción anterior)')}
                        items={visibleWhatsOut.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleBooking.length > 0 && (
                    <Section
                        title={__('Cita (agenda en línea)')}
                        items={visibleBooking.map((t) => ({ tag: t.tag, label: t.label, hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleWhatsapp.length > 0 && (
                    <Section
                        title={__('Mensaje de WhatsApp recibido')}
                        items={visibleWhatsapp.map((t) => ({ tag: t.tag, label: __(t.label), hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {context === 'automation' && visibleApproval.length > 0 && (
                    <Section
                        title={__('Aprobación')}
                        items={visibleApproval.map((t) => ({ tag: t.tag, label: t.label, hint: `{{${t.tag}}}` }))}
                        onPick={onPick}
                    />
                )}
                {visibleSystem.length > 0 && (
                    <Section
                        title={__('Sistema')}
                        items={visibleSystem}
                        onPick={onPick}
                    />
                )}
                {visibleFields.length === 0 && visibleSystem.length === 0 && (
                    <p className="imcrm-px-2 imcrm-py-3 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                        {__('No hay variables que coincidan.')}
                    </p>
                )}
            </div>
        </div>
    );
}

interface SectionProps {
    title: string;
    items: Array<{ tag: string; label: string; hint?: string }>;
    onPick: (tag: string) => void;
}

function Section({ title, items, onPick }: SectionProps): JSX.Element {
    return (
        <div className="imcrm-mb-2 imcrm-flex imcrm-flex-col imcrm-gap-1">
            <div className="imcrm-px-1 imcrm-text-[10px] imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                {title}
            </div>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-1">
                {items.map((it) => (
                    <button
                        key={it.tag}
                        type="button"
                        onClick={() => onPick(it.tag)}
                        title={it.hint}
                        className={cn(
                            'imcrm-rounded-md imcrm-border imcrm-border-primary/30 imcrm-bg-primary/10 imcrm-px-2 imcrm-py-1 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary',
                            'hover:imcrm-bg-primary/20',
                        )}
                    >
                        {it.label}
                    </button>
                ))}
            </div>
        </div>
    );
}
