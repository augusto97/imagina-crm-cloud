import { EMAIL_FIELDS_BLOCK_TYPES, emailTextDoc, type EmailBlock, type EmailDesign, type EmailInnerBlock } from '@imagina-base/shared';

import { makeBlock, makeInner } from './emailDesignOps';

/**
 * v0.1.524 — «Secciones listas» del editor de correos: varios bloques de los
 * que YA existen, armados y con las variables de la lista puestas. No es un
 * formato nuevo: al agregarla quedan bloques sueltos que se editan, se mueven
 * y se borran como cualquiera. PURO (la miniatura se dibuja con estos mismos
 * bloques: nunca promete algo distinto de lo que agrega).
 */
export interface SectionField {
    slug: string;
    label: string;
    type: string;
}

export interface SectionContext {
    fields: readonly SectionField[];
    /** Nombre de la empresa (encabezado y pie). */
    company: string;
    /** Acento del correo (bandas y detalles). */
    accent: string;
}

export type SectionGroup = 'start' | 'body' | 'end';

export interface EmailSection {
    key: string;
    group: SectionGroup;
    label: string;
    hint: string;
    build: (ctx: SectionContext) => EmailBlock[];
}

/** Un color mezclado con blanco (`amount` 0-1 = cuánto blanco): fondos suaves del mismo tono. */
export function tint(hex: string, amount: number): string {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) return '#f3f6f9';
    const mix = (c: string | undefined): string => {
        const v = parseInt(c ?? 'ff', 16);
        return Math.round(v + (255 - v) * amount)
            .toString(16)
            .padStart(2, '0');
    };
    return `#${mix(m[1])}${mix(m[2])}${mix(m[3])}`;
}

const NAME_HINT = /^(nombre|name|cliente|contacto|persona|paciente|alumn|titular|razon)/i;
const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** El campo con el nombre de la persona a la que se le escribe, si la lista tiene uno que lo parezca. */
export function nameField(fields: readonly SectionField[]): string | null {
    const texts = fields.filter((f) => f.type === 'text');
    return (texts.find((f) => NAME_HINT.test(f.slug)) ?? texts.find((f) => NAME_HINT.test(plain(f.label))))?.slug ?? null;
}

/** Los primeros campos que tiene sentido mostrar (sin columnas de sistema ni textos largos). */
export function summaryFields(fields: readonly SectionField[], max = 5): string[] {
    const skip = new Set(['long_text', 'autonumber', 'created_at', 'updated_at', 'created_by', 'updated_by']);
    return fields
        .filter((f) => EMAIL_FIELDS_BLOCK_TYPES.includes(f.type) && !skip.has(f.type))
        .slice(0, max)
        .map((f) => f.slug);
}

const greeting = (ctx: SectionContext): string => {
    const name = nameField(ctx.fields);
    return name ? `Hola, {{${name}}}` : 'Hola';
};

function block<T extends EmailBlock['type']>(type: T, patch: Partial<Extract<EmailBlock, { type: T }>>): EmailBlock {
    return { ...makeBlock(type), ...patch } as EmailBlock;
}
function inner<T extends EmailInnerBlock['type']>(type: T, patch: Partial<Extract<EmailInnerBlock, { type: T }>>): EmailInnerBlock {
    return { ...makeInner(type), ...patch } as EmailInnerBlock;
}

export const EMAIL_SECTIONS: readonly EmailSection[] = [
    {
        key: 'header-logo',
        group: 'start',
        label: 'Encabezado con logo',
        hint: 'Tu logo centrado y una línea fina debajo.',
        build: (ctx) => [
            block('image', { alt: ctx.company, width: 30, padding: 'md' }),
            block('divider', { padding: 'none' }),
        ],
    },
    {
        key: 'header-band',
        group: 'start',
        label: 'Título en una banda',
        hint: 'Una banda de color con el título del correo.',
        build: (ctx) => [
            block('heading', { text: 'El título de tu correo', level: 1, align: 'center', color: '#ffffff', background: ctx.accent, padding: 'lg' }),
        ],
    },
    {
        key: 'greeting',
        group: 'start',
        label: 'Saludo',
        hint: 'Saluda por su nombre y abre el mensaje.',
        build: (ctx) => [
            block('heading', { text: greeting(ctx), level: 2 }),
            block('text', { doc: emailTextDoc('Te escribimos para contarte cómo va todo.') }),
        ],
    },
    {
        key: 'record',
        group: 'body',
        label: 'Datos del registro',
        hint: 'Los campos principales en una tabla, con su título.',
        build: (ctx) => [
            block('heading', { text: 'El resumen', level: 3 }),
            block('fields', { slugs: summaryFields(ctx.fields) }),
        ],
    },
    {
        key: 'figure',
        group: 'body',
        label: 'Dato destacado',
        hint: 'Un monto o una fecha en grande, sobre un fondo suave.',
        build: (ctx) => {
            const money = ctx.fields.find((f) => f.type === 'currency');
            const date = ctx.fields.find((f) => f.type === 'date');
            const [label, value] = money
                ? [money.label, `{{${money.slug}|moneda}}`]
                : date
                  ? [date.label, `{{${date.slug}|larga}}`]
                  : ['Referencia', '#{{record.id}}'];
            const background = tint(ctx.accent, 0.92);
            return [
                block('text', { doc: emailTextDoc(label), align: 'center', size: 'sm', color: '#5b6472', background, style: { padding_top: 22, padding_bottom: 2 } }),
                block('heading', { text: value, level: 1, align: 'center', background, style: { padding_top: 0, padding_bottom: 24 } }),
            ];
        },
    },
    {
        key: 'cta',
        group: 'body',
        label: 'Llamada a la acción',
        hint: 'Una frase corta y un botón grande, sobre un fondo suave.',
        build: (ctx) => {
            const background = tint(ctx.accent, 0.92);
            return [
                block('heading', { text: '¿Seguimos?', level: 2, align: 'center', background, style: { padding_top: 28, padding_bottom: 4 } }),
                block('text', { doc: emailTextDoc('Con un clic nos confirmas y nos ponemos en marcha.'), align: 'center', background, style: { padding_top: 4, padding_bottom: 4 } }),
                block('button', { label: 'Confirmar', url: 'https://', background, style: { padding_top: 10, padding_bottom: 28 } }),
            ];
        },
    },
    {
        key: 'notice',
        group: 'body',
        label: 'Aviso importante',
        hint: 'Un recuadro que no se pasa por alto.',
        build: () => [
            block('text', {
                doc: emailTextDoc('Ten en cuenta: escribe aquí lo que no puede pasar por alto.'),
                background: '#fff7e0',
                color: '#5c4300',
                padding: 'md',
                style: { bg_mode: 'box', radius: 6, border_width: 4, border_color: '#f2b84b', border_sides: ['left'], padding_top: 14, padding_bottom: 14, padding_left: 16, padding_right: 16 },
            }),
        ],
    },
    {
        key: 'image-text',
        group: 'body',
        label: 'Imagen y texto',
        hint: 'Una imagen al lado de su título y su texto.',
        build: () => [
            block('columns', {
                ratio: '1-2',
                valign: 'middle',
                padding: 'md',
                columns: [
                    { blocks: [inner('image', { alt: '' })] },
                    { blocks: [inner('heading', { text: 'Un título corto' }), inner('text', { doc: emailTextDoc('Cuéntalo en una o dos frases.') })] },
                ],
            }),
        ],
    },
    {
        key: 'two-columns',
        group: 'body',
        label: 'Dos columnas',
        hint: 'Dos temas lado a lado; en el celular, uno debajo del otro.',
        build: () => [
            block('columns', {
                padding: 'md',
                columns: [
                    { blocks: [inner('heading', { text: 'Primer tema' }), inner('text', { doc: emailTextDoc('Lo esencial en una frase.') })] },
                    { blocks: [inner('heading', { text: 'Segundo tema' }), inner('text', { doc: emailTextDoc('Lo esencial en una frase.') })] },
                ],
            }),
        ],
    },
    {
        key: 'steps',
        group: 'body',
        label: 'Tres pasos',
        hint: 'Qué sigue, explicado en tres pasos numerados.',
        build: (ctx) => {
            const step = (n: string, text: string): { blocks: EmailInnerBlock[] } => ({
                blocks: [
                    inner('heading', { text: n, level: 1, align: 'center', color: ctx.accent, padding: 'none' }),
                    inner('text', { doc: emailTextDoc(text), align: 'center', size: 'sm' }),
                ],
            });
            return [
                block('heading', { text: 'Qué sigue', level: 3, align: 'center' }),
                block('columns', { padding: 'md', columns: [step('1', 'Revisas la información.'), step('2', 'Nos confirmas por aquí.'), step('3', 'Empezamos a trabajar.')] }),
            ];
        },
    },
    {
        key: 'closing',
        group: 'end',
        label: 'Despedida y firma',
        hint: 'Cierra el mensaje y agrega la firma.',
        build: () => [
            block('text', { doc: emailTextDoc('Cualquier duda, responde este correo.') }),
            block('signature', {}),
        ],
    },
    {
        key: 'footer',
        group: 'end',
        label: 'Pie con tu empresa',
        hint: 'El nombre de la empresa y por qué llega este correo, en letra pequeña.',
        build: (ctx) => {
            const company = ctx.company || 'Tu empresa';
            return [
                block('divider', { padding: 'md' }),
                block('text', {
                    doc: {
                        type: 'doc',
                        content: [
                            { type: 'paragraph', content: [{ type: 'text', text: company, marks: [{ type: 'bold' }] }] },
                            { type: 'paragraph', content: [{ type: 'text', text: `Recibes este correo porque estás en contacto con ${company}.` }] },
                        ],
                    },
                    align: 'center',
                    size: 'sm',
                    color: '#6b7280',
                    paragraph_spacing: 4,
                    padding: 'md',
                }),
            ];
        },
    },
];

export const SECTION_GROUP_LABELS: Record<SectionGroup, string> = { start: 'Para empezar', body: 'En el medio', end: 'Para cerrar' };

export function sectionByKey(key: string): EmailSection | null {
    return EMAIL_SECTIONS.find((s) => s.key === key) ?? null;
}

/**
 * Una plantilla llega con las variables de ESTA lista: el saludo con el campo
 * del nombre y la tabla «Datos del registro» con los primeros campos (antes
 * quedaba en «Elige qué campos mostrar»).
 */
export function fitTemplate(design: EmailDesign, ctx: Pick<SectionContext, 'fields' | 'company'>): EmailDesign {
    const name = nameField(ctx.fields);
    const slugs = summaryFields(ctx.fields);
    const hello = (s: string): string => (name && s === 'Hola' ? `Hola, {{${name}}}` : s);
    // Con función: un «$» en el nombre de la empresa no es un patrón de reemplazo.
    const company = (s: string, value = ctx.company): string => (ctx.company ? s.replace(/Tu empresa/g, () => value) : s);
    const companyJson = JSON.stringify(ctx.company).slice(1, -1);
    return {
        ...design,
        blocks: design.blocks.map((b) => {
            if (b.type === 'fields' && b.slugs.length === 0) return { ...b, slugs };
            if (b.type === 'heading') return { ...b, text: company(hello(b.text)) };
            if (b.type === 'text' && b.doc) return { ...b, doc: JSON.parse(company(JSON.stringify(b.doc), companyJson)) as typeof b.doc };
            return b;
        }),
    };
}
