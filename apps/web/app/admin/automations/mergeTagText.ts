import { __, _n } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';

/**
 * v0.1.524 — El texto con variables, sin React: partirlo en trozos (lo escrito
 * y cada `{{variable}}`), pasarlo al documento del editor y de vuelta SIN
 * cambiar un solo carácter, y leer o cambiar cómo se muestra una variable
 * (`{{monto|moneda}}`). Lo que se guarda es siempre el mismo texto de antes.
 */

/** Una variable en una sola línea. */
const TAG_RE = /\{\{[ \t]*([^{}\n]+?)[ \t]*\}\}/g;

export type TextPart = { text: string } | { raw: string };

export function splitTags(line: string): TextPart[] {
    const out: TextPart[] = [];
    let at = 0;
    for (const m of line.matchAll(TAG_RE)) {
        if (m.index > at) out.push({ text: line.slice(at, m.index) });
        out.push({ raw: m[0] });
        at = m.index + m[0].length;
    }
    if (at < line.length) out.push({ text: line.slice(at) });
    return out;
}

/** Lo de adentro de las llaves, sin espacios: `{{ monto|moneda }}` → `monto|moneda`. */
export function tagBody(raw: string): string {
    return raw.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '');
}

// ─────────────────────────── Texto ⇄ documento del editor ───────────────────────────

export interface TokenDocNode {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    content?: TokenDocNode[];
}

export const TAG_NODE = 'mergeTag';

/** Un renglón por párrafo; en una casilla de una línea, los saltos pasan a espacios. */
export function normalizeText(value: string, multiline: boolean): string {
    const text = value.replace(/\r\n?/g, '\n');
    return multiline ? text : text.replace(/\n+/g, ' ');
}

export function textToDoc(value: string, multiline: boolean): TokenDocNode {
    return {
        type: 'doc',
        content: normalizeText(value, multiline)
            .split('\n')
            .map((line) => {
                const content = splitTags(line).map((p): TokenDocNode => ('raw' in p ? { type: TAG_NODE, attrs: { raw: p.raw } } : { type: 'text', text: p.text }));
                return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
            }),
    };
}

export function docToText(doc: TokenDocNode): string {
    return (doc.content ?? [])
        .map((p) => (p.content ?? []).map((n) => (n.type === TAG_NODE ? String(n.attrs?.raw ?? '') : (n.text ?? ''))).join(''))
        .join('\n');
}

// ─────────────────────────── Cómo se muestra una variable ───────────────────────────

/** Los modificadores que cambian la forma del dato (los de fecha, `|+1m`, se respetan). */
const FORMATS = new Set(['label', 'value', 'pesos', 'letras', 'larga', 'fecha', 'fechahora', 'moneda', 'numero', 'qr', 'mayusculas']);

export interface TagFormat {
    /** El sufijo que se guarda: `|moneda`, `.nombre`, o nada (el dato tal cual). */
    suffix: string;
    label: string;
    example: string;
}

export const NUMERIC: ReadonlySet<string> = new Set(['number', 'currency', 'percent', 'rollup', 'computed']);
export const PEOPLE: ReadonlySet<string> = new Set(['user', 'created_by', 'updated_by']);
/** Fecha con hora (el momento en que se creó o cambió, incluido). */
export const INSTANTS: ReadonlySet<string> = new Set(['datetime', 'created_at', 'updated_at']);

/** Las formas de mostrar un campo; la primera es la que lee mejor una persona. */
export function formatsFor(field: Pick<FieldEntity, 'type'>): TagFormat[] {
    const plain = (example: string, label = __('Tal como se guarda')): TagFormat => ({ suffix: '', label, example });
    if (field.type === 'select' || field.type === 'multi_select') {
        return [
            { suffix: '|label', label: __('El nombre de la opción'), example: __('En negociación') },
            plain('en_negociacion', __('Su valor interno')),
        ];
    }
    if (field.type === 'checkbox') return [{ suffix: '|label', label: __('Sí o No'), example: __('Sí') }, plain('true')];
    if (field.type === 'currency') {
        return [
            { suffix: '|moneda', label: __('Con la moneda'), example: 'COP 1.250.000' },
            { suffix: '|numero', label: __('Número con separadores'), example: '1.250.000' },
            { suffix: '|pesos', label: __('En letras'), example: __('un millón doscientos cincuenta mil pesos') },
            plain('1250000'),
        ];
    }
    if (NUMERIC.has(field.type)) {
        return [
            { suffix: '|numero', label: __('Número con separadores'), example: '1.250.000' },
            { suffix: '|pesos', label: __('En letras'), example: __('un millón doscientos cincuenta mil pesos') },
            plain('1250000'),
        ];
    }
    if (field.type === 'date') {
        return [
            { suffix: '|fecha', label: __('Fecha corta'), example: '21/10/2026' },
            { suffix: '|larga', label: __('Fecha larga'), example: __('21 de octubre de 2026') },
            plain('2026-10-21'),
        ];
    }
    if (INSTANTS.has(field.type)) {
        return [
            { suffix: '|fechahora', label: __('Fecha y hora'), example: '21/10/2026 14:30' },
            { suffix: '|fecha', label: __('Sólo la fecha'), example: '21/10/2026' },
            { suffix: '|larga', label: __('Fecha larga'), example: __('21 de octubre de 2026') },
            plain('2026-10-21T19:30:00Z'),
        ];
    }
    if (PEOPLE.has(field.type)) {
        return [
            { suffix: '.nombre', label: __('Su nombre'), example: __('Laura Gómez') },
            { suffix: '.email', label: __('Su correo'), example: 'laura@empresa.com' },
            plain('12', __('Su ID en la app')),
        ];
    }
    if (field.type === 'team') return [{ suffix: '.nombre', label: __('El nombre del equipo'), example: __('Ventas') }, plain('3', __('Su ID en la app'))];
    if (field.type === 'text' || field.type === 'autonumber') {
        return [plain(__('Café Aurora'), __('Tal cual')), { suffix: '|mayusculas', label: __('En mayúsculas'), example: __('CAFÉ AURORA') }, { suffix: '|qr', label: __('Código QR (imagen)'), example: 'PNG' }];
    }
    return [plain('', __('Tal cual'))];
}

/**
 * Para qué es la casilla donde se escribe: un texto que lee una persona, un
 * correo de destino, o un dato que va a otro campo u otro sistema (ahí la
 * variable va tal como se guarda).
 */
export type TagUse = 'text' | 'email' | 'raw';

/** La variable que se inserta al elegir un campo, según para qué es la casilla. */
export function tagForField(field: Pick<FieldEntity, 'type' | 'slug'>, use: TagUse): string {
    if (use === 'raw') return field.slug;
    if (use === 'email') return PEOPLE.has(field.type) ? `${field.slug}.email` : field.slug;
    return field.slug + formatsFor(field)[0]!.suffix;
}

export interface ParsedTag {
    /** El campo, si la variable es de un campo de la lista. */
    field: FieldEntity | null;
    /** `before.` cuando es el valor anterior. */
    before: boolean;
    /** Lo que cambia la forma (`|moneda`, `.nombre`). */
    suffix: string;
    /** Los modificadores que no son de forma (`|+1m`), tal como venían. */
    rest: string;
}

export function parseTag(raw: string, fields: FieldEntity[]): ParsedTag {
    const [path = '', ...mods] = tagBody(raw).split('|');
    const before = path.startsWith('before.');
    const clean = before ? path.slice('before.'.length) : path;
    let field = fields.find((f) => f.slug === clean) ?? null;
    let suffix = '';
    const person = /^(.+)\.(nombre|email)$/.exec(clean);
    if (!field && person) {
        field = fields.find((f) => f.slug === person[1] && (PEOPLE.has(f.type) || f.type === 'team')) ?? null;
        if (field) suffix = `.${person[2]}`;
    }
    const shape = mods.filter((m) => FORMATS.has(m));
    if (shape.length > 0) suffix += shape.map((m) => `|${m}`).join('');
    return { field, before, suffix, rest: mods.filter((m) => !FORMATS.has(m)).map((m) => `|${m}`).join('') };
}

/** La misma variable con otra forma: conserva `before.` y lo que suma o resta a la fecha. */
export function withFormat(raw: string, suffix: string, fields: FieldEntity[]): string {
    const tag = parseTag(raw, fields);
    if (!tag.field) return raw;
    const person = suffix.startsWith('.') ? suffix : '';
    const mods = suffix.startsWith('|') ? suffix : '';
    return `{{${tag.before ? 'before.' : ''}${tag.field.slug}${person}${tag.rest}${mods}}}`;
}

/** Lo que hay que saber además del nombre: «en letras», «+1 mes», «antes». */
export function tagNote(tag: ParsedTag): string {
    const notes: string[] = [];
    if (tag.before) notes.push(__('antes'));
    for (const m of tag.rest.matchAll(/\|([+-])(\d+)([dmy])/g)) {
        const n = Number(m[2]);
        const unit = m[3] === 'd' ? _n('día', 'días', n) : m[3] === 'm' ? _n('mes', 'meses', n) : _n('año', 'años', n);
        notes.push(`${m[1] === '-' ? '−' : '+'}${n} ${unit}`);
    }
    if (tag.suffix.includes('.email')) notes.push(__('correo'));
    if (tag.suffix.includes('|pesos') || tag.suffix.includes('|letras')) notes.push(__('en letras'));
    if (tag.suffix.includes('|larga')) notes.push(__('fecha larga'));
    if (tag.suffix.includes('|qr')) notes.push('QR');
    if (tag.suffix.includes('|mayusculas')) notes.push(__('en mayúsculas'));
    return notes.join(', ');
}

/** «Monto · en letras»: cómo se lee una variable en la casilla. */
export function tagLabel(raw: string, fields: FieldEntity[], names: ReadonlyMap<string, string>, fallback: (body: string) => string): string {
    const body = tagBody(raw);
    const tag = parseTag(raw, fields);
    if (tag.field) {
        const note = tagNote(tag);
        return note === '' ? tag.field.label : `${tag.field.label} · ${note}`;
    }
    return names.get(body) ?? names.get(body.split('|')[0]!) ?? fallback(body);
}
