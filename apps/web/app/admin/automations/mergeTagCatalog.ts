import { useContext, useMemo } from 'react';
import {
    APPROVAL_MERGE_TAGS,
    BOOKING_MERGE_TAGS,
    COMMENT_VARIABLES,
    EMAIL_MERGE_TAGS,
    ERROR_VARIABLES,
    FILE_VARIABLES,
    MEETING_MERGE_TAGS,
    PAYMENT_MERGE_TAGS,
    SIGNATURE_MERGE_TAGS,
    SLA_MERGE_TAGS,
    SUBSCRIPTION_MERGE_TAGS,
    WHATS_ACTION_MERGE_TAGS,
    WHATS_EVENT_MERGE_TAGS,
    WHATSAPP_MERGE_TAGS,
} from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';

import { useEditLinkForms } from '../forms/useForms';
import { useAutomationListId } from './config-editors';
import { AutomationFlowContext, StepVariablesContext } from './flowContext';
import { INSTANTS, NUMERIC, PEOPLE, tagForField, type TagUse } from './mergeTagText';

/**
 * v0.1.524 — Todo lo que se puede insertar en una casilla con variables, por
 * grupos. Antes vivía dentro del selector; ahora lo comparten el selector, el
 * menú que aparece al escribir `{{` y las etiquetas (que muestran el nombre de
 * la variable en vez de su código).
 */

export type MergeTagContext = 'automation' | 'document';

export interface MergeTagItem {
    tag: string;
    label: string;
    hint?: string;
    /** El campo de la lista, para dibujar su ícono. */
    field?: FieldEntity;
}

export interface MergeTagSection {
    title: string;
    items: MergeTagItem[];
}

export interface CatalogSection extends MergeTagSection {
    id: string;
    /** Abierta al entrar: los campos y lo que existe en este punto del flujo. */
    open?: boolean;
}

/** v0.1.402 — Las variables `{{whatsapp.x}}` del mensaje que llegó y de los avisos de Whats, sin repetirse. */
const WHATSAPP_ALL_TAGS = [...WHATSAPP_MERGE_TAGS, ...WHATS_EVENT_MERGE_TAGS.filter((t) => !WHATSAPP_MERGE_TAGS.some((w) => w.tag === t.tag))];

const isDate = (f: FieldEntity): boolean => f.type === 'date' || INSTANTS.has(f.type);

const fromTags = (tags: ReadonlyArray<{ tag: string; label: string }>): MergeTagItem[] => tags.map((t) => ({ tag: t.tag, label: __(t.label) }));
const fromKeys = (prefix: string, vars: ReadonlyArray<{ key: string; label: string }>): MergeTagItem[] =>
    vars.map((v) => ({ tag: `${prefix}.${v.key}`, label: __(v.label) }));

/** Lo que trae el disparador (el correo que llegó, el comentario, la firma…): sólo existe con él. */
function triggerSection(trigger: string | undefined): CatalogSection[] {
    switch (trigger) {
        case 'email_received':
            return [{ id: 'trigger', open: true, title: __('Correo recibido'), items: fromTags(EMAIL_MERGE_TAGS) }];
        case 'sla_alert':
            return [{ id: 'trigger', open: true, title: __('SLA del ticket'), items: fromTags(SLA_MERGE_TAGS) }];
        case 'comment_added':
            return [{ id: 'trigger', open: true, title: __('Comentario'), items: fromKeys('comentario', COMMENT_VARIABLES) }];
        case 'signature_event':
            return [{ id: 'trigger', open: true, title: __('Firma'), items: fromTags(SIGNATURE_MERGE_TAGS) }];
        case 'file_added':
            return [{ id: 'trigger', open: true, title: __('Archivo subido'), items: fromKeys('archivo', FILE_VARIABLES) }];
        default:
            return [];
    }
}

/** Lo que no depende de la lista: el PDF, el formulario, el cobro, la cita… */
function fixedSections(): CatalogSection[] {
    return [
        {
            id: 'pdf',
            title: __('Último PDF generado'),
            items: [
                { tag: 'pdf.link', label: __('Enlace al PDF generado'), hint: __('vale 30 días') },
                { tag: 'pdf.nombre', label: __('Nombre del PDF generado') },
                { tag: 'pdf.numero', label: __('Número del PDF generado'), hint: __('si la plantilla numera') },
            ],
        },
        {
            id: 'form',
            title: __('Formulario'),
            items: [
                { tag: 'formulario.nombre', label: __('Nombre del formulario'), hint: __('el que llenaron') },
                { tag: 'formulario.titulo', label: __('Título del formulario'), hint: __('el que ve quien responde') },
                { tag: 'formulario.pagina', label: __('Página desde donde se envió'), hint: __('la dirección') },
                { tag: 'formulario.llego_desde', label: __('Sitio desde donde llegó'), hint: __('el anterior') },
                { tag: 'formulario.utm_campaign', label: __('Campaña (utm_campaign)') },
                { tag: 'formulario.utm_source', label: __('Origen de la campaña (utm_source)') },
            ],
        },
        {
            id: 'button',
            title: __('Botón'),
            items: [
                { tag: 'boton.nombre', label: __('Botón presionado'), hint: __('su texto') },
                { tag: 'boton.persona', label: __('Quién presionó el botón'), hint: __('su nombre') },
                { tag: 'boton.email', label: __('Correo de quien presionó'), hint: __('para responderle') },
            ],
        },
        {
            id: 'checklist',
            title: __('Checklist'),
            items: [
                { tag: 'checklist.nombre', label: __('Checklist completado'), hint: __('su nombre') },
                { tag: 'checklist.items', label: __('Ítems del checklist'), hint: __('cuántos tenía') },
            ],
        },
        { id: 'payment', title: __('Cobro (link de pago / pago recibido)'), items: fromTags(PAYMENT_MERGE_TAGS) },
        { id: 'subscription', title: __('Suscripción (débito automático)'), items: fromTags(SUBSCRIPTION_MERGE_TAGS) },
        { id: 'meeting', title: __('Reunión (la que creó una acción anterior)'), items: fromTags(MEETING_MERGE_TAGS) },
        { id: 'whats', title: __('Whats (lo que dejó una acción anterior)'), items: fromTags(WHATS_ACTION_MERGE_TAGS) },
        { id: 'booking', title: __('Cita (agenda en línea)'), items: fromTags(BOOKING_MERGE_TAGS) },
        { id: 'whatsapp', title: __('Mensaje de WhatsApp recibido'), items: fromTags(WHATSAPP_ALL_TAGS) },
        { id: 'approval', title: __('Aprobación'), items: fromTags(APPROVAL_MERGE_TAGS) },
    ];
}

let fixedNames: Map<string, string> | null = null;
/** El nombre de una variable del catálogo sin mirar la lista: para los textos de ayuda. */
export function fixedTagName(tag: string): string | undefined {
    fixedNames ??= tagNames([
        ...fixedSections(),
        ...['email_received', 'sla_alert', 'comment_added', 'signature_event', 'file_added'].flatMap(triggerSection),
        { id: 'error', title: '', items: ERROR_VARIABLES.map((v) => ({ tag: v.key, label: __(v.label) })) },
    ]);
    return fixedNames.get(tag);
}

export function useMergeTagSections({
    fields: all,
    context = 'automation',
    extra,
    use = 'raw',
}: {
    fields: FieldEntity[];
    context?: MergeTagContext;
    /** Variables propias del lugar (las filas de totales de un documento). */
    extra?: MergeTagSection[];
    use?: TagUse;
}): CatalogSection[] {
    // v0.1.288 — en una automatización, cada paso suma lo que existe en ese
    // punto del flujo: el vinculado de un bucle y las respuestas de los
    // webhooks anteriores (con las rutas de una respuesta real, si la hay).
    const stepVars = useContext(StepVariablesContext);
    const trigger = useContext(AutomationFlowContext)?.triggerType;
    // v0.1.360 — el enlace para que la persona actualice su registro con un formulario.
    const automationListId = useAutomationListId();
    const editForms = useEditLinkForms(context === 'automation' ? automationListId : undefined).data;

    return useMemo(() => {
        const auto = context === 'automation';
        const fields = all.filter((f) => f.type !== 'relation' && f.type !== 'button');
        const of = (test: (f: FieldEntity) => boolean, make: (f: FieldEntity) => MergeTagItem): MergeTagItem[] => fields.filter(test).map((f) => ({ ...make(f), field: f }));
        const own = (extra ?? []).map((s, i): CatalogSection => ({ ...s, id: `extra-${i}`, open: true }));

        const sections: CatalogSection[] = [
            {
                id: 'fields',
                open: true,
                title: __('Campos del registro'),
                items: of(() => true, (f) => ({ tag: auto ? tagForField(f, use) : f.slug, label: f.label })),
            },
            ...(auto ? stepVars.map((s, i): CatalogSection => ({ ...s, id: `step-${i}`, open: true })) : []),
            ...(auto ? triggerSection(trigger) : []),
            ...own,
            // Un campo Persona guarda el id: `.email` / `.nombre` lo hacen útil en un correo.
            ...(auto
                ? [
                      {
                          id: 'people',
                          title: __('Personas y equipos'),
                          items: [
                              ...of((f) => PEOPLE.has(f.type), (f) => ({ tag: `${f.slug}.nombre`, label: `${f.label} · ${__('nombre')}` })),
                              ...of((f) => PEOPLE.has(f.type), (f) => ({ tag: `${f.slug}.email`, label: `${f.label} · ${__('correo')}` })),
                              ...of((f) => f.type === 'team', (f) => ({ tag: `${f.slug}.nombre`, label: `${f.label} · ${__('nombre del equipo')}` })),
                          ],
                      },
                  ]
                : []),
            {
                id: 'system',
                title: __('Fecha, enlace y datos del sistema'),
                items: [
                    ...(auto
                        ? [
                              { tag: 'date.today|fecha', label: __('Fecha de hoy'), hint: '21/10/2026' },
                              { tag: 'date.now|fechahora', label: __('Fecha y hora de ahora'), hint: '21/10/2026 14:30' },
                          ]
                        : []),
                    { tag: 'date.today|larga', label: __('Hoy · fecha larga'), hint: __('8 de octubre de 2026') },
                    { tag: 'date.today', label: auto ? __('Fecha de hoy, para otro sistema') : __('Fecha de hoy'), hint: 'AAAA-MM-DD' },
                    { tag: 'date.now', label: auto ? __('Fecha y hora, para otro sistema') : __('Fecha y hora del disparo'), hint: 'AAAA-MM-DD HH:MM:SS (UTC)' },
                    { tag: 'record.id', label: __('ID del registro'), hint: '#42' },
                    // v0.1.344 — el enlace a la ficha y la imagen de su código QR.
                    { tag: 'registro.enlace', label: __('Enlace a la ficha del registro'), hint: 'https://…/records/42' },
                    { tag: 'registro.qr', label: __('Código QR del registro (imagen)'), hint: __('Para un bloque Imagen o el encabezado de WhatsApp') },
                    ...(editForms ?? []).map((f) => ({
                        tag: `formulario.${f.id}.enlace`,
                        label: sprintf(__('Enlace para actualizar con «%s»'), f.title),
                        hint: __('Abre el formulario con sus datos; al enviarlo, actualiza este registro'),
                    })),
                ],
            },
            // Sin modificador la variable sale cruda (1250000, 2026-10-21T19:30:00Z):
            // lo que espera otro sistema, no una persona.
            {
                id: 'formats',
                title: __('Los campos con otro formato'),
                items: [
                    ...of((f) => f.type === 'select' || f.type === 'multi_select' || f.type === 'checkbox', (f) => ({
                        tag: `${f.slug}|label`,
                        label: `${f.label} · ${__('nombre de la opción')}`,
                        hint: __('lo que se lee, no su valor interno'),
                    })),
                    ...(auto
                        ? [
                              ...of((f) => f.type === 'currency', (f) => ({ tag: `${f.slug}|moneda`, label: `${f.label} · ${__('moneda')}`, hint: 'COP 1.250.000' })),
                              ...of((f) => NUMERIC.has(f.type) && f.type !== 'currency', (f) => ({ tag: `${f.slug}|numero`, label: `${f.label} · ${__('número')}`, hint: '1.250.000' })),
                              ...of((f) => isDate(f), (f) => ({ tag: `${f.slug}|fecha`, label: `${f.label} · ${__('fecha')}`, hint: '21/10/2026' })),
                              ...of((f) => INSTANTS.has(f.type), (f) => ({ tag: `${f.slug}|fechahora`, label: `${f.label} · ${__('fecha y hora')}`, hint: '21/10/2026 14:30' })),
                          ]
                        : []),
                    // v0.1.266 — montos en palabras y fechas largas (cuentas de cobro, recibos).
                    ...of((f) => NUMERIC.has(f.type), (f) => ({ tag: `${f.slug}|pesos`, label: `${f.label} · ${__('en letras')}`, hint: __('un millón quinientos mil pesos') })),
                    ...of((f) => isDate(f), (f) => ({ tag: `${f.slug}|larga`, label: `${f.label} · ${__('fecha larga')}`, hint: __('8 de octubre de 2026') })),
                    // v0.1.344 — el QR de un código (SKU, boleta) como imagen.
                    ...(auto
                        ? of((f) => f.type === 'text' || f.type === 'autonumber' || f.type === 'number', (f) => ({ tag: `${f.slug}|qr`, label: `${f.label} · ${__('código QR (imagen)')}` }))
                        : []),
                ],
            },
        ];
        if (!auto) return sections.filter((s) => s.items.length > 0);

        // El valor que tenía el campo ANTES del cambio que disparó: en una
        // recurrencia, `{{before.proximo_cobro}}` es el período que acaba de vencer.
        const textUse = use === 'text' ? 'text' : 'raw';
        sections.push(
            { id: 'before', title: __('Valor anterior (antes del cambio)'), items: of(() => true, (f) => ({ tag: `before.${tagForField(f, textUse)}`, label: `${f.label} · ${__('antes')}` })) },
            ...fixedSections(),
        );
        return sections.filter((s) => s.items.length > 0);
    }, [all, context, extra, use, stepVars, trigger, editForms]);
}

const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Busca por nombre, por código y por el título del grupo, sin importar tildes. */
export function searchSections(sections: CatalogSection[], query: string): CatalogSection[] {
    const words = plain(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return sections;
    return sections
        .map((s) => ({ ...s, items: s.items.filter((it) => words.every((w) => plain(`${it.label} ${it.tag} ${s.title}`).includes(w))) }))
        .filter((s) => s.items.length > 0);
}

/** El nombre de cada variable del catálogo (la primera gana), para las etiquetas. */
export function tagNames(sections: CatalogSection[]): Map<string, string> {
    const out = new Map<string, string>();
    for (const s of sections) for (const it of s.items) if (!it.field && !out.has(it.tag)) out.set(it.tag, it.label);
    return out;
}
