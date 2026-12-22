import type { RichNode } from '../schemas/rich-text';
import type { EmailBlock, EmailDesign, EmailInnerBlock, EmailTheme } from '../schemas/email-design';
import { EMAIL_DESIGN_VERSION } from '../schemas/email-design';

/**
 * v0.1.265 — Diseños de arranque del editor de correos (ADR-S34). Usan sólo
 * variables genéricas (`{{record.id}}`, `{{date.today}}`) o ninguna: los
 * campos de cada lista los elige la persona. El color de acento se reemplaza
 * por el de la marca de la empresa al aplicarlos. «Tu empresa» y la tabla de
 * datos las completa el editor con la lista abierta (`fitTemplate`).
 */

export interface EmailTemplate {
    key: string;
    name: string;
    description: string;
    design: EmailDesign;
}

const theme = (patch: Partial<EmailTheme> = {}): EmailTheme => ({
    background: '#f4f5f7',
    surface: '#ffffff',
    text: '#1f2937',
    muted: '#6b7280',
    accent: '#0e7490',
    font: 'modern',
    width: 600,
    radius: 8,
    dark: { enabled: false, background: '#0f1115', surface: '#1b1d22', text: '#e8eaed', muted: '#a1a7b3' },
    ...patch,
});

/** Documento de texto a partir de párrafos (una línea = un párrafo). */
export function emailTextDoc(...paragraphs: Array<string | RichNode>): RichNode {
    return {
        type: 'doc',
        content: paragraphs.map((p) =>
            typeof p === 'string'
                ? { type: 'paragraph', content: p ? [{ type: 'text', text: p }] : [] }
                : p,
        ),
    };
}

const bold = (text: string): RichNode => ({ type: 'text', text, marks: [{ type: 'bold' }] });
const para = (...content: RichNode[]): RichNode => ({ type: 'paragraph', content });
const txt = (text: string): RichNode => ({ type: 'text', text });

/** Acento de fábrica y su versión clara: al aplicar la plantilla se cambian por los de la marca. */
const ACCENT = '#0e7490';
const SOFT = '#ecf4f6';
const GREY = '#6b7280';

type Of<T extends EmailBlock['type']> = Extract<EmailBlock, { type: T }>;
type Heading = Of<'heading'>;
type Text = Of<'text'>;
type Button = Of<'button'>;

const heading = (id: string, text: string, level: 1 | 2 | 3, patch: Partial<Heading> = {}): Heading => ({ id, type: 'heading', text, level, align: 'left', ...patch });
const text = (id: string, doc: string | RichNode, patch: Partial<Text> = {}): Text => ({
    id,
    type: 'text',
    doc: typeof doc === 'string' ? emailTextDoc(doc) : doc,
    align: 'left',
    size: 'md',
    ...patch,
});
const button = (id: string, label: string, url: string, patch: Partial<Button> = {}): Button => ({ id, type: 'button', label, url, align: 'center', full_width: false, ...patch });
/** La línea chica en mayúsculas que va encima de un título. */
const overline = (id: string, label: string, patch: Partial<Text> = {}): Text =>
    text(id, label, { size: 'sm', color: ACCENT, padding: 'none', style: { font_weight: 700, letter_spacing: 1, text_transform: 'uppercase', font_size: 12 }, ...patch });
/** Una cifra o una fecha en grande sobre un fondo suave: rótulo arriba, valor debajo. */
const figure = (id: string, label: string, value: string, background: string): [Text, Heading] => [
    text(`${id}l`, label, { align: 'center', size: 'sm', color: '#4b5563', background, style: { padding_top: 22, padding_bottom: 2 } }),
    heading(`${id}v`, value, 1, { align: 'center', background, style: { padding_top: 0, padding_bottom: 24 } }),
];
const step = (id: string, n: string, title: string, body: string): { blocks: EmailInnerBlock[] } => ({
    blocks: [
        heading(`${id}n`, n, 1, { align: 'center', color: ACCENT, padding: 'none' }),
        heading(`${id}h`, title, 3, { align: 'center', padding: 'none', style: { font_size: 16 } }),
        text(`${id}t`, body, { align: 'center', size: 'sm' }),
    ],
});
/** Los datos del registro dentro de un recuadro (los campos los pone el editor al aplicarla). */
const summary = (id: string): EmailBlock => ({
    id,
    type: 'fields',
    title: '',
    slugs: [],
    layout: 'table',
    padding: 'md',
    style: { bg_mode: 'box', border_width: 1, border_color: '#e2e6ec', radius: 8, padding_top: 6, padding_right: 18, padding_bottom: 6, padding_left: 18 },
});
const footer = (line: string): EmailBlock[] => [
    { id: 'zd', type: 'divider', thickness: 1, padding: 'md' },
    text('zf', { type: 'doc', content: [para(bold('Tu empresa')), para(txt(line))] }, { align: 'center', size: 'sm', color: GREY, paragraph_spacing: 4 }),
];

const design = (blocks: EmailBlock[], patch: Partial<EmailTheme> = {}): EmailDesign => ({ version: EMAIL_DESIGN_VERSION, theme: theme(patch), blocks });

export const EMAIL_TEMPLATES: readonly EmailTemplate[] = [
    {
        key: 'blank',
        name: 'En blanco',
        description: 'Una hoja vacía para armar desde cero.',
        design: design([]),
    },
    {
        key: 'simple',
        name: 'Mensaje simple',
        description: 'Título, texto y la firma. El correo de todos los días.',
        design: design([
            heading('h1', 'Hola', 2),
            text('t1', emailTextDoc('Te escribimos para contarte cómo va todo.', 'Cualquier duda, responde este correo.')),
            { id: 'g1', type: 'signature' },
        ]),
    },
    {
        key: 'notice',
        name: 'Aviso con botón',
        description: 'Banda de color con el título, el mensaje y un botón de acción.',
        design: design([
            heading('h1', 'Tenemos novedades', 1, { align: 'center', color: '#ffffff', background: ACCENT, padding: 'lg' }),
            text('t1', 'Cuéntale aquí a tu cliente qué pasó y qué tiene que hacer.', { align: 'center', size: 'lg', padding: 'lg' }),
            button('b1', 'Ver detalles', 'https://'),
            ...footer('Recibes este correo porque eres cliente nuestro.'),
        ]),
    },
    {
        key: 'record',
        name: 'Notificación con datos',
        description: 'Avisa que algo cambió, con los datos del registro en una tabla y el enlace a la ficha.',
        design: design([
            overline('o1', 'Registro #{{record.id}}'),
            heading('h1', 'Hay novedades', 2),
            text('t1', 'Estos son los datos actualizados:'),
            summary('f1'),
            button('b1', 'Abrir el registro', '{{registro.enlace}}', { align: 'left' }),
            { id: 'g1', type: 'signature' },
        ]),
    },
    {
        key: 'status',
        name: 'Avance de un pedido',
        description: 'Tres pasos con el punto en el que va, y el resumen debajo.',
        design: design([
            heading('h1', 'Tu solicitud ya está en marcha', 1, { align: 'center', padding: 'md' }),
            text('t1', 'Así va, paso a paso:', { align: 'center' }),
            {
                id: 'c1',
                type: 'columns',
                padding: 'md',
                columns: [step('s1', '1', 'Recibida', 'Ya tenemos todo.'), step('s2', '2', 'En proceso', 'Estamos en esto.'), step('s3', '3', 'Lista', 'Te avisamos al terminar.')],
            },
            summary('f1'),
            { id: 'g1', type: 'signature' },
        ]),
    },
    {
        key: 'quote',
        name: 'Propuesta o cotización',
        description: 'El resumen de la propuesta y un botón para aceptarla.',
        design: design([
            overline('o1', 'Propuesta #{{record.id}}'),
            heading('h1', 'Tu propuesta está lista', 1),
            text('t1', 'Preparamos esto con lo que nos contaste. Revísalo con calma y dinos si quieres cambiar algo.'),
            summary('f1'),
            heading('h2', '¿Seguimos?', 2, { align: 'center', background: SOFT, style: { padding_top: 28, padding_bottom: 4 } }),
            text('t2', 'Con tu visto bueno empezamos esta misma semana.', { align: 'center', background: SOFT, style: { padding_top: 4, padding_bottom: 4 } }),
            button('b1', 'Aceptar la propuesta', 'https://', { background: SOFT, style: { padding_top: 10, padding_bottom: 28 } }),
            { id: 'g1', type: 'signature' },
        ]),
    },
    {
        key: 'payment',
        name: 'Recordatorio de pago',
        description: 'Concepto, monto y el botón para pagar (después de «Crear link de pago»).',
        design: design(
            [
                heading('h1', 'Tu factura está lista', 1),
                text('t1', { type: 'doc', content: [para(txt('Te recordamos que tienes un pago pendiente por '), bold('{{pago.concepto}}'), txt('.'))] }),
                { id: 's0', type: 'spacer', height: 8 },
                ...figure('m1', 'Total a pagar', '{{pago.monto|moneda}}', '#edf7f0'),
                { id: 's1', type: 'spacer', height: 12 },
                button('b1', 'Pagar ahora', '{{pago.link}}', { full_width: true }),
                text('t2', 'Si ya pagaste, ignora este mensaje. ¡Gracias!', { align: 'center', size: 'sm', color: GREY }),
                { id: 'g1', type: 'signature' },
            ],
            { accent: '#15803d' },
        ),
    },
    {
        key: 'appointment',
        name: 'Recordatorio de cita',
        description: 'La fecha en grande, dónde es y un botón para confirmar.',
        design: design([
            heading('h1', 'Te esperamos', 1, { align: 'center', padding: 'md' }),
            ...figure('m1', 'Tu cita es el', '{{date.today|larga}}', SOFT),
            {
                id: 'c1',
                type: 'columns',
                padding: 'lg',
                columns: [
                    { blocks: [heading('c1h', 'Dónde', 3, { style: { font_size: 16 } }), text('c1t', 'Escribe aquí la dirección o el enlace de la llamada.', { size: 'sm' })] },
                    { blocks: [heading('c2h', 'Ten en cuenta', 3, { style: { font_size: 16 } }), text('c2t', 'Llega diez minutos antes y trae tu documento.', { size: 'sm' })] },
                ],
            },
            button('b1', 'Confirmar mi asistencia', 'https://'),
            text('t2', '¿No puedes ese día? Responde este correo y la cambiamos.', { align: 'center', size: 'sm', color: GREY }),
            { id: 'g1', type: 'signature' },
        ]),
    },
    {
        key: 'welcome',
        name: 'Bienvenida',
        description: 'Una banda de bienvenida, tres pasos para empezar y un botón.',
        design: design(
            [
                heading('h1', '¡Te damos la bienvenida!', 1, { align: 'center', color: '#ffffff', background: ACCENT, style: { padding_top: 40, padding_bottom: 40, font_size: 30 } }),
                text('t1', 'Gracias por sumarte. Así empiezas:', { align: 'center', size: 'lg', padding: 'lg' }),
                {
                    id: 'c1',
                    type: 'columns',
                    padding: 'none',
                    columns: [
                        step('s1', '1', 'Completa tus datos', 'Así podemos atenderte mejor.'),
                        step('s2', '2', 'Conoce al equipo', 'Te asignamos una persona de contacto.'),
                        step('s3', '3', 'Escríbenos', 'Responde este correo cuando quieras.'),
                    ],
                },
                button('b1', 'Empezar', 'https://', { padding: 'lg' }),
                { id: 'g1', type: 'signature' },
            ],
            { background: '#eef2f7' },
        ),
    },
    {
        key: 'thanks',
        name: 'Gracias y tu opinión',
        description: 'Agradece y pide una reseña con un botón.',
        design: design([
            heading('s1', '★★★★★', 2, { align: 'center', color: '#e8a317', padding: 'md', style: { letter_spacing: 4, font_size: 26 } }),
            heading('h1', '¡Gracias por elegirnos!', 1, { align: 'center' }),
            text('t1', 'Tu opinión nos ayuda a mejorar y a que otras personas nos conozcan. Es un minuto.', { align: 'center', size: 'lg' }),
            button('b1', 'Dejar mi opinión', 'https://', { padding: 'md' }),
            ...footer('Recibes este correo porque eres cliente nuestro.'),
        ]),
    },
    {
        key: 'newsletter',
        name: 'Novedades',
        description: 'Una noticia principal y dos más cortas lado a lado.',
        design: design(
            [
                overline('o1', '{{date.today|larga}}', { color: '#9a3412', padding: 'sm' }),
                heading('h0', 'Novedades del mes', 1, { style: { font_size: 34 } }),
                { id: 'd0', type: 'divider', thickness: 3, color: '#9a3412', length: 12, align: 'left', padding: 'sm' },
                heading('h1', 'La noticia principal', 2, { padding: 'sm' }),
                text('t1', 'Cuéntala en un párrafo: qué cambió, a quién le sirve y desde cuándo. Lo más importante, en la primera línea.'),
                button('b1', 'Leer más', 'https://', { align: 'left' }),
                {
                    id: 'c1',
                    type: 'columns',
                    padding: 'lg',
                    columns: [
                        {
                            background: '#fbf4ef',
                            style: { radius: 8, padding_top: 16, padding_right: 16, padding_bottom: 16, padding_left: 16 },
                            blocks: [
                                heading('n1h', 'Primera noticia', 3),
                                text('n1t', 'Un resumen corto, de una o dos frases.', { size: 'sm' }),
                            ],
                        },
                        {
                            background: '#fbf4ef',
                            style: { radius: 8, padding_top: 16, padding_right: 16, padding_bottom: 16, padding_left: 16 },
                            blocks: [
                                heading('n2h', 'Segunda noticia', 3),
                                text('n2t', 'Un resumen corto, de una o dos frases.', { size: 'sm' }),
                            ],
                        },
                    ],
                },
                ...footer('Te escribimos una vez al mes con lo más importante.'),
            ],
            { font: 'serif', accent: '#9a3412' },
        ),
    },
];

/** Un color mezclado con blanco: el fondo suave que acompaña a un acento. */
function softOf(hex: string): string {
    const mix = (i: number): string => {
        const v = parseInt(hex.slice(i, i + 2), 16);
        return Math.round(v + (255 - v) * 0.92)
            .toString(16)
            .padStart(2, '0');
    };
    return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/**
 * El diseño de una plantilla con el acento de la marca de la empresa: el
 * color de los botones, las bandas, los números y sus fondos suaves. Las que
 * traen su propio color (pago, novedades) lo conservan.
 */
export function emailTemplateDesign(key: string, accent?: string | null): EmailDesign {
    const tpl = EMAIL_TEMPLATES.find((t) => t.key === key) ?? EMAIL_TEMPLATES[0]!;
    const raw = JSON.stringify(tpl.design);
    if (!accent || !/^#[0-9a-fA-F]{6}$/.test(accent) || tpl.design.theme.accent !== ACCENT) return JSON.parse(raw) as EmailDesign;
    return JSON.parse(raw.split(`"${ACCENT}"`).join(`"${accent}"`).split(`"${SOFT}"`).join(`"${softOf(accent)}"`)) as EmailDesign;
}
