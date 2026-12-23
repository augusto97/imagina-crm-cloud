import { addDaysYmd, zonedInstant } from '../schemas/timezone';
import { foldSearchText, searchTokenPattern, SEARCHABLE_FIELD_TYPES } from './search';
import { normalizeDateString, parseNumberText, type TextDateFormat, type TextNumberFormat } from './text-coercion';

/**
 * Entender lo que alguien escribe en «Buscar» — UNA definición para el
 * buscador de arriba (Ctrl+K), el de cada lista y la búsqueda en el navegador
 * de las listas chicas.
 *
 * Dos pasos, los dos puros:
 *  1. `parseSearch`: el texto → PARTES. Cada parte es una palabra o varias que
 *     juntas son una sola cosa («$ 1 500 000», «15 de marzo de 2026»), con lo
 *     que además puede querer decir: un número, una fecha o el número de un
 *     registro.
 *  2. `planSearch`: las partes contra los campos VISIBLES de una lista → qué
 *     valores guardados buscar (las opciones cuya etiqueta coincide, los ids
 *     de las personas y los equipos con ese nombre, el rango del número…).
 *
 * Con el plan, el servidor arma su SQL (`records/search-sql.ts`: todo por
 * parámetros) y el navegador filtra en memoria (`matchesSearchPlan`). Se exigen
 * TODAS las partes, cada una en cualquier campo; y toda lectura con tipo es
 * ADEMÁS del texto: «2026» sigue encontrando un «Contrato 2026».
 */

/** Cómo escribe la empresa los números y las fechas. */
export interface SearchFormat {
    numberFormat?: TextNumberFormat;
    dateFormat?: TextDateFormat;
    /** Zona de la empresa: el día de una «fecha y hora» se cuenta en su reloj. */
    timeZone?: string;
}

export type SearchDate =
    /** Un día, un mes: `[from, to)` en AAAA-MM-DD. */
    | { kind: 'range'; from: string; to: string }
    /** «15/3»: ese día de cualquier año (`03-15`). */
    | { kind: 'month_day'; md: string }
    /** «15/03/2026 14:30»: ese minuto, en el reloj de la empresa (sólo «fecha y hora»). */
    | { kind: 'minute'; day: string; h: number; m: number };

export interface SearchNumber {
    value: number;
    /** Decimales que escribió («1500,50» → 2): hasta ahí se compara. */
    decimals: number;
    /** Escrito con «%»: sólo cuenta en un campo de porcentaje. */
    percent: boolean;
}

export interface SearchPart {
    /**
     * Lo que hay que leer en los textos, plegado (sin acentos ni mayúsculas):
     * cada una puede estar en un campo distinto. Un monto con espacios
     * («1 500 000») es UNA sola, con sus espacios.
     */
    words: string[];
    /** «#28» o «28»: el número del registro. */
    recordId: number | null;
    number: SearchNumber | null;
    date: SearchDate | null;
}

/** Tope de partes y de palabras de una búsqueda (cada una es una comparación por fila). */
const MAX_PARTS = 8;
const MAX_WORDS = 16;
const MAX_WORD_LENGTH = 64;
/** Con más letras no es una búsqueda: es un texto pegado. */
export const SEARCH_MAX_LENGTH = 200;

const MONTHS: ReadonlyMap<string, number> = new Map(
    [
        ['enero', 'ene'],
        ['febrero', 'feb'],
        ['marzo', 'mar'],
        ['abril', 'abr'],
        ['mayo', 'may'],
        ['junio', 'jun'],
        ['julio', 'jul'],
        ['agosto', 'ago'],
        ['septiembre', 'setiembre', 'sept', 'sep'],
        ['octubre', 'oct'],
        ['noviembre', 'nov'],
        ['diciembre', 'dic'],
    ].flatMap((names, i) => names.map((n): [string, number] => [n, i + 1])),
);

/** Códigos y símbolos de moneda que pueden ir sueltos junto al monto («$ 1.500», «1.500 COP»). */
const CURRENCY_WORDS: ReadonlySet<string> = new Set([
    '$', 'us$', 'u$s', 'cop$', 'mx$', 'r$', 's/', 's/.', 'bs', 'bs.', '€', '£', '₡', '₲',
    'cop', 'usd', 'eur', 'mxn', 'ars', 'clp', 'pen', 'brl', 'uyu', 'pyg', 'bob', 'crc', 'gtq', 'hnl', 'nio', 'dop', 'ves', 'cad', 'gbp',
]);

/** Un número con sus separadores, con o sin moneda pegada y «%»: «$1.500.000», «-3,5%», «1500». */
const NUMBER_WORD_RE = /^([+-]?)(?:[a-z]{0,3}\$|s\/\.?|[€£₡₲])?([+-]?)(\d[\d.,']*)(%?)(?:\$|€)?$/;
/** La primera cifra de un monto escrito con espacios de miles («1 500 000», «$1 500 000»). */
const FIRST_GROUP_RE = /^[+-]?(?:[a-z]{0,3}\$|s\/\.?|[€£₡₲])?[+-]?\d{1,3}$/;
const YEAR_RE = /^(?:19|20|21)\d{2}$/;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** El texto escrito → sus partes. Sin nada que buscar, lista vacía. */
export function parseSearch(text: string, format: SearchFormat = {}): SearchPart[] {
    const words = splitWords(text);
    const parts: SearchPart[] = [];
    for (let i = 0; i < words.length && parts.length < MAX_PARTS; ) {
        const span = dateAt(words, i, format) ?? numberAt(words, i, format) ?? { part: singlePart(words[i]!), size: 1 };
        // La misma palabra dos veces no agrega nada.
        const key = JSON.stringify(span.part);
        if (!parts.some((p) => JSON.stringify(p) === key)) parts.push(span.part);
        i += span.size;
    }
    return parts;
}

function splitWords(text: string): string[] {
    // Los caracteres de control no se escriben: estorban en los patrones.
    // eslint-disable-next-line no-control-regex
    const clean = foldSearchText(text.slice(0, SEARCH_MAX_LENGTH)).replace(/[\u0000-\u0008\u000e-\u001f\u007f]/g, '');
    const all = clean
        .split(/\s+/u)
        .map((w) => trimWord(w).slice(0, MAX_WORD_LENGTH))
        .filter((w) => w !== '')
        .slice(0, MAX_WORDS);
    // «Bogotá – Cali», «Acme · 1500»: un signo suelto no es algo que buscar
    // (salvo el de moneda, que se lee con su número, o que sea lo único).
    const useful = all.filter((w) => /[\p{L}\p{N}]/u.test(w) || CURRENCY_WORDS.has(w) || w === '%');
    return useful.length > 0 ? useful : all;
}

/** Sin las comillas que rodean la palabra ni la coma de la frase («Lucía,» «"Acme"»). */
function trimWord(word: string): string {
    const out = word.replace(/^[«"“”]+/u, '').replace(/[»"“”;,]+$/u, '');
    return out === '' ? word : out;
}

function singlePart(word: string): SearchPart {
    const id = /^#(\d{1,15})$/.exec(word);
    return { words: [word], recordId: id ? positiveInt(id[1]!) : null, number: null, date: null };
}

function positiveInt(digits: string): number | null {
    const n = Number(digits);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ─── Números ───────────────────────────────────────────────────────────

/**
 * El número que empieza en la palabra `i`: con su moneda suelta a un lado
 * («$ 1.500.000», «1.500.000 COP»), con «%» y con espacios de miles
 * («1 500 000»: un primer grupo de 1 a 3 cifras y los demás de 3).
 */
function numberAt(words: readonly string[], i: number, format: SearchFormat): { part: SearchPart; size: number } | null {
    let at = i;
    if (CURRENCY_WORDS.has(words[at]!)) at += 1;
    const first = words[at];
    if (first === undefined || !NUMBER_WORD_RE.test(first)) return null;

    let end = at + 1;
    let text = first;
    if (FIRST_GROUP_RE.test(first)) {
        while (end < words.length && /^\d{3}(?:[.,]\d{1,6})?%?$/.test(words[end]!)) {
            text += words[end]!;
            end += 1;
            if (!/^\d{3}$/.test(words[end - 1]!)) break; // los decimales o el «%» lo cierran
        }
    }
    const spaced = end - at > 1;
    // Lo que se busca en los textos: el número como una sola cosa, sin la moneda suelta.
    const said = words.slice(at, end).join(' ');
    let percent = text.endsWith('%');
    if (!percent && words[end] === '%') {
        percent = true;
        end += 1;
    } else if (at === i && end < words.length && CURRENCY_WORDS.has(words[end]!)) {
        end += 1;
    }
    const read = readNumber(text, format, spaced);
    if (read === null) return null;
    const plain = end - i === 1 && /^\d{1,15}$/.test(first);
    return {
        part: {
            words: [said],
            recordId: plain ? positiveInt(first) : null,
            number: { ...read, percent },
            date: null,
        },
        size: end - i,
    };
}

/** El valor y los decimales escritos; `null` si los separadores no cuadran («15.03.2026», «1.500.0»). */
function readNumber(text: string, format: SearchFormat, spaced: boolean): { value: number; decimals: number } | null {
    const m = NUMBER_WORD_RE.exec(text);
    if (!m) return null;
    const body = m[3]!.replace(/'/g, '');
    if (!/^\d+(?:[.,]\d+)*$/.test(body)) return null;
    const digits = body.replace(/\D/g, '');
    if (digits.length > 15) return null;
    if (!wellGrouped(body)) return null;
    // «1 500,250»: los miles ya son los espacios, el signo que queda es el decimal.
    const spacedDecimal = spaced ? /^(\d+)[.,](\d+)$/.exec(body) : null;
    const value = spacedDecimal ? Number(`${spacedDecimal[1]}.${spacedDecimal[2]}`) : parseNumberText(body, format.numberFormat);
    if (value === null) return null;
    let decimals = 0;
    while (decimals < digits.length && Math.abs(Number(digits) / 10 ** decimals - value) > 1e-9 * Math.max(1, value)) decimals += 1;
    return { value: m[1] === '-' || m[2] === '-' ? -value : value, decimals };
}

/** Los separadores de miles van cada tres cifras; el decimal, uno solo y al final. */
function wellGrouped(body: string): boolean {
    const seps = [...body.matchAll(/[.,]/g)].map((x) => x[0]);
    if (seps.length <= 1) return true;
    const groups = body.split(/[.,]/);
    const mixed = new Set(seps).size > 1;
    if (mixed && (seps.lastIndexOf(seps[0]!) !== seps.length - 2 || seps[seps.length - 1] === seps[0])) return false;
    const thousands = mixed ? groups.slice(0, -1) : groups;
    return thousands[0]!.length <= 3 && thousands.slice(1).every((g) => g.length === 3);
}

// ─── Fechas ────────────────────────────────────────────────────────────

/** La fecha que empieza en la palabra `i`: «15/03/2026», «15/3», «2026-03», «15 de marzo de 2026», «marzo 2026». */
function dateAt(words: readonly string[], i: number, format: SearchFormat): { part: SearchPart; size: number } | null {
    const found = numericDate(words[i]!, format) ?? writtenDate(words, i);
    if (!found) return null;
    let { date, size } = found;
    if (date.kind === 'range' && date.to === addDaysYmd(date.from, 1)) {
        const time = timeAt(words, i + size);
        if (time) {
            date = { kind: 'minute', day: date.from, h: time.h, m: time.m };
            size += time.size;
        }
    }
    const said = words.slice(i, i + size);
    // Los enlaces («de», «del») no se exigen en los textos.
    return { part: { words: found.written ? said.filter((w) => w !== 'de' && w !== 'del') : said, recordId: null, number: null, date }, size };
}

interface FoundDate {
    date: SearchDate;
    size: number;
    written?: boolean;
}

function numericDate(word: string, format: SearchFormat): FoundDate | null {
    // AAAA-MM-DD, DD/MM/AAAA (y con - o .): la misma lectura que importar o pegar.
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(word) || /^\d{1,2}([/.-])\d{1,2}\1(?:\d{2}|\d{4})$/.test(word)) {
        const ymd = normalizeDateString(word, 'date', { dateFormat: format.dateFormat });
        return isRealDay(ymd) ? { date: dayRange(ymd), size: 1 } : null;
    }
    let m = /^(\d{4})[-/](\d{1,2})$/.exec(word);
    if (m) return monthFound(Number(m[1]), Number(m[2]), 1);
    m = /^(\d{1,2})[-/](\d{4})$/.exec(word);
    if (m) return monthFound(Number(m[2]), Number(m[1]), 1);
    m = /^(\d{1,2})\/(\d{1,2})$/.exec(word);
    if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        const monthFirst = format.dateFormat === 'mdy' ? !(a > 12 && b <= 12) : b > 12 && a <= 12;
        const md = monthFirst ? monthDay(a, b) : monthDay(b, a);
        return md === null ? null : { date: { kind: 'month_day', md }, size: 1 };
    }
    return null;
}

function writtenDate(words: readonly string[], i: number): FoundDate | null {
    let at = i;
    const word = (): string => (words[at] ?? '').replace(/[.,]$/, '');
    const skipDe = (): void => {
        if (word() === 'de' || word() === 'del') at += 1;
    };
    const dayAt = (): number | null => (/^\d{1,2}$/.test(word()) && Number(word()) >= 1 && Number(word()) <= 31 ? Number(word()) : null);
    const yearAt = (): number | null => {
        const back = at;
        skipDe();
        if (YEAR_RE.test(word())) return Number(words[at++]!.replace(/[.,]$/, ''));
        at = back;
        return null;
    };

    // «15 de marzo [de 2026]»
    let day = dayAt();
    if (day !== null) {
        at += 1;
        skipDe();
        const month = MONTHS.get(word());
        if (month === undefined) return null;
        at += 1;
        return dayFound(yearAt(), month, day, () => at - i);
    }
    // «marzo [de] 2026», «marzo 15 [de 2026]»
    const month = MONTHS.get(word());
    if (month === undefined) return null;
    at += 1;
    const year = yearAt();
    if (year !== null) return { ...monthFound(year, month, at - i)!, written: true };
    day = dayAt();
    if (day === null) return null; // «marzo» solo es una palabra (o un nombre)
    at += 1;
    return dayFound(yearAt(), month, day, () => at - i);
}

function dayFound(year: number | null, month: number, day: number, size: () => number): FoundDate | null {
    const md = monthDay(month, day);
    if (md === null) return null;
    if (year === null) return { date: { kind: 'month_day', md }, size: size(), written: true };
    const ymd = `${year}-${md}`;
    return isRealDay(ymd) ? { date: dayRange(ymd), size: size(), written: true } : null;
}

/** «31/02/2026» no existe: no se busca como fecha. */
function isRealDay(ymd: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(ymd) && addDaysYmd(ymd, 0) === ymd;
}

function dayRange(ymd: string): SearchDate {
    return { kind: 'range', from: ymd, to: addDaysYmd(ymd, 1) };
}

function monthFound(year: number, month: number, size: number): FoundDate | null {
    if (month < 1 || month > 12 || !YEAR_RE.test(String(year))) return null;
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
    return { date: { kind: 'range', from: `${year}-${pad2(month)}-01`, to: next }, size };
}

/** `MM-DD` si el día existe en ese mes (el 29 de febrero cuenta). */
function monthDay(month: number, day: number): string | null {
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2024, month, 0)).getUTCDate()) return null;
    return `${pad2(month)}-${pad2(day)}`;
}

/** La hora que sigue a un día: «14:30», «2:30 pm», «2:30 p. m.». */
function timeAt(words: readonly string[], i: number): { h: number; m: number; size: number } | null {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?(a|p)?\.?m?\.?$/.exec(words[i] ?? '');
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2]);
    let half = m[3];
    let size = 1;
    if (half === undefined) {
        const next = words[i + 1] ?? '';
        if (/^[ap]\.?m\.?$/.test(next)) {
            half = next[0];
            size = 2;
        } else if (/^[ap]\.?$/.test(next) && /^m\.?$/.test(words[i + 2] ?? '')) {
            half = next[0];
            size = 3;
        }
    }
    if (half === 'p' && h < 12) h += 12;
    if (half === 'a' && h === 12) h = 0;
    return h > 23 || min > 59 ? null : { h, m: min, size };
}

// ─── El plan: las partes contra los campos de una lista ────────────────

/** Un campo que participa en la búsqueda (los ocultos NO se pasan: buscar por ellos sería un oráculo). */
export interface SearchField {
    id: number;
    type: string;
    config?: Record<string, unknown> | null;
}

/** Los nombres que ve quien busca, para los campos de persona y de equipo. */
export interface SearchNames {
    users?: ReadonlyArray<{ id: number; name: string }>;
    teams?: ReadonlyArray<{ id: number; name: string }>;
}

/** Lo que hay que encontrar en el valor GUARDADO de un campo. */
export type SearchProbe =
    /** Una de estas opciones, personas o equipos (el valor o algún elemento de la lista). */
    | { kind: 'values'; field: number; type: string; values: Array<string | number> }
    /** `[min, max)`. */
    | { kind: 'number'; field: number; type: string; min: number; max: number }
    /** `[from, to)` en AAAA-MM-DD. */
    | { kind: 'date'; field: number; type: string; from: string; to: string }
    | { kind: 'date_md'; field: number; type: string; md: string }
    /** `[from, to)`: instantes ISO en UTC. */
    | { kind: 'instant'; field: number; type: string; from: string; to: string }
    | { kind: 'instant_md'; field: number; type: string; md: string; timeZone: string };

export interface PlannedWord {
    word: string;
    /** Opciones, personas y equipos cuyo NOMBRE contiene la palabra. */
    probes: SearchProbe[];
}

/** Una parte se cumple si coincide ENTERA (número, fecha, id) o si cada palabra aparece en algún campo. */
export interface PlannedPart {
    recordId: number | null;
    probes: SearchProbe[];
    words: PlannedWord[];
}

export interface SearchPlan {
    parts: PlannedPart[];
    /** Campos cuyo texto se mira. */
    textFields: number[];
    /** De esos, los teléfonos: también se comparan sólo con sus dígitos. */
    phoneFields: number[];
}

const OPTION_TYPES: ReadonlySet<string> = new Set(['select', 'multi_select']);
const PERSON_TYPES: ReadonlySet<string> = new Set(['user', 'created_by', 'updated_by']);
const NUMBER_TYPES: ReadonlySet<string> = new Set(['number', 'currency', 'percent']);
const INSTANT_TYPES: ReadonlySet<string> = new Set(['datetime', 'created_at', 'updated_at']);

/** ¿Hace falta traer los nombres de las personas / los equipos para esta búsqueda? */
export function searchNeedsNames(parts: readonly SearchPart[], fields: readonly SearchField[]): { users: boolean; teams: boolean } {
    const wordy = parts.some((p) => p.words.some((w) => /\p{L}/u.test(w)));
    return {
        users: wordy && fields.some((f) => PERSON_TYPES.has(f.type)),
        teams: wordy && fields.some((f) => f.type === 'team'),
    };
}

export function planSearch(
    parts: readonly SearchPart[],
    fields: readonly SearchField[],
    opts: {
        /** Qué campos se leen como texto (por defecto, los de siempre: `SEARCHABLE_FIELD_TYPES`). */
        isText?: (field: SearchField) => boolean;
        names?: SearchNames;
        timeZone?: string;
    } = {},
): SearchPlan {
    const text = fields.filter(opts.isText ?? ((f) => SEARCHABLE_FIELD_TYPES.has(f.type)));
    const names = opts.names ?? {};
    const options = fields.filter((f) => OPTION_TYPES.has(f.type)).map((f) => ({ field: f, options: optionLabels(f.config) }));
    const users = (names.users ?? []).map((u) => ({ id: u.id, name: foldSearchText(u.name) }));
    const teams = (names.teams ?? []).map((t) => ({ id: t.id, name: foldSearchText(t.name) }));

    const named = (word: string): SearchProbe[] => {
        const out: SearchProbe[] = [];
        const add = (f: SearchField, values: Array<string | number>): void => {
            if (values.length > 0) out.push({ kind: 'values', field: f.id, type: f.type, values });
        };
        for (const o of options) add(o.field, o.options.filter((x) => x.label.includes(word)).map((x) => x.value));
        const people = users.filter((u) => u.name.includes(word)).map((u) => u.id);
        const inTeams = teams.filter((t) => t.name.includes(word)).map((t) => t.id);
        for (const f of fields) {
            if (PERSON_TYPES.has(f.type)) add(f, people);
            else if (f.type === 'team') add(f, inTeams);
        }
        return out;
    };

    return {
        textFields: text.map((f) => f.id),
        phoneFields: text.filter((f) => f.type === 'phone').map((f) => f.id),
        parts: parts.map((p) => ({
            recordId: p.recordId,
            probes: [...numberProbes(p.number, fields), ...dateProbes(p.date, fields, opts.timeZone ?? 'UTC')],
            words: p.words.map((word) => ({ word, probes: named(word) })),
        })),
    };
}

function optionLabels(config: Record<string, unknown> | null | undefined): Array<{ value: string; label: string }> {
    const raw = config?.options;
    if (!Array.isArray(raw)) return [];
    const out: Array<{ value: string; label: string }> = [];
    for (const o of raw as Array<{ value?: unknown; label?: unknown } | null>) {
        const value = o?.value;
        if (typeof value !== 'string' || value === '') continue;
        out.push({ value, label: foldSearchText(typeof o?.label === 'string' && o.label !== '' ? o.label : value) });
    }
    return out;
}

/** Los decimales con los que se MUESTRA un campo numérico: los suyos o los de siempre (moneda 2, los demás 0). */
export function shownDecimals(field: { type: string; config?: Record<string, unknown> | null }): number {
    const raw = field.config?.precision;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.min(Math.floor(raw), 10);
    return field.type === 'currency' ? 2 : 0;
}

/**
 * El número se compara como se LEE: 33,333333 en un campo de dos decimales se
 * muestra 33,33 y así se busca. Con menos decimales de los que se muestran,
 * los que faltan pueden ser cualquiera («1.500.000» encuentra 1.500.000,50);
 * con más, afina.
 */
function numberProbes(n: SearchNumber | null, fields: readonly SearchField[]): SearchProbe[] {
    if (!n) return [];
    return fields
        .filter((f) => (n.percent ? f.type === 'percent' : NUMBER_TYPES.has(f.type)))
        .map((f) => {
            const shown = shownDecimals(f);
            const half = 0.5 / 10 ** Math.max(n.decimals, shown);
            const size = Math.abs(n.value);
            const low = size - half;
            const high = n.decimals < shown ? size + 1 / 10 ** n.decimals - half : size + half;
            const [min, max] = n.value < 0 ? [-high, -low] : [low, high];
            return { kind: 'number', field: f.id, type: f.type, min: clean(min), max: clean(max) };
        });
}

/** Sin el ruido del punto flotante (103789.99499999999). */
function clean(n: number): number {
    const r = Number(n.toFixed(11));
    return Object.is(r, -0) ? 0 : r;
}

function dateProbes(d: SearchDate | null, fields: readonly SearchField[], timeZone: string): SearchProbe[] {
    if (!d) return [];
    const out: SearchProbe[] = [];
    for (const f of fields) {
        const base = { field: f.id, type: f.type };
        if (f.type === 'date') {
            if (d.kind === 'range') out.push({ kind: 'date', ...base, from: d.from, to: d.to });
            else if (d.kind === 'month_day') out.push({ kind: 'date_md', ...base, md: d.md });
        } else if (INSTANT_TYPES.has(f.type)) {
            if (d.kind === 'month_day') out.push({ kind: 'instant_md', ...base, md: d.md, timeZone });
            else if (d.kind === 'minute') {
                const from = zonedInstant(d.day, timeZone, { h: d.h, m: d.m });
                out.push({ kind: 'instant', ...base, from: from.toISOString(), to: new Date(from.getTime() + 60_000).toISOString() });
            } else {
                out.push({
                    kind: 'instant',
                    ...base,
                    from: zonedInstant(d.from, timeZone).toISOString(),
                    to: zonedInstant(d.to, timeZone).toISOString(),
                });
            }
        }
    }
    return out;
}

/**
 * El patrón (sintaxis común a JavaScript y a las ARE de Postgres) con el que
 * se lee una palabra del plan en los textos:
 *  - un monto con espacios («1 500 000») vale seguido o con cualquier signo
 *    entre grupo y grupo, pero junto: no un 1, un 500 y un 000 sueltos;
 *  - un código sin sus ceros («tck-42») también encuentra «TCK-0042».
 */
export function searchWordPattern(word: string): string {
    if (word.includes(' ')) return word.split(' ').map(searchTokenPattern).join('[^0-9]{0,3}');
    const base = searchTokenPattern(word);
    const code = /^([a-z][a-z0-9_/-]{0,20}[-_/]|[a-z]{1,10})([1-9]\d{0,9})$/.exec(word);
    if (!code) return base;
    return `(?:${base}|${searchTokenPattern(code[1]!)}0+${code[2]}(?:[^0-9]|$))`;
}

/**
 * El patrón de «es exactamente esto»: un texto que sea lo escrito y nada más
 * (el título completo, el ID automático con o sin sus ceros).
 */
export function searchExactPattern(text: string): string {
    const words = foldSearchText(text.trim().slice(0, SEARCH_MAX_LENGTH)).split(/\s+/u).filter((w) => w !== '');
    return `^\\s*${words.map(searchWordPattern).join('\\s+')}\\s*$`;
}

// ─── Evaluar el plan en memoria ────────────────────────────────────────

/** Una fila como la ve el evaluador: el valor guardado de cada campo por su id. */
export interface SearchRow {
    id: number;
    value: (fieldId: number) => unknown;
    /** Texto de la descripción, si participa. */
    description?: string | null;
}

const patterns = new Map<string, RegExp>();
function patternOf(word: string): RegExp {
    let re = patterns.get(word);
    if (!re) {
        if (patterns.size > 200) patterns.clear();
        re = new RegExp(searchWordPattern(word));
        patterns.set(word, re);
    }
    return re;
}

/** ¿La fila cumple TODA la búsqueda? La misma regla que el SQL del servidor. */
export function matchesSearchPlan(plan: SearchPlan, row: SearchRow): boolean {
    const texts = plan.textFields.map((id) => fieldText(row, id, plan.phoneFields.includes(id)));
    if (row.description) texts.push(row.description);
    const blob = texts.join(' ');
    return plan.parts.every(
        (p) =>
            (p.recordId !== null && p.recordId === row.id) ||
            p.probes.some((x) => probeMatches(x, row)) ||
            p.words.every((w) => patternOf(w.word).test(blob) || w.probes.some((x) => probeMatches(x, row))),
    );
}

function fieldText(row: SearchRow, id: number, phone: boolean): string {
    const v = row.value(id);
    if (v === null || v === undefined || v === '') return '';
    const text = Array.isArray(v) ? v.map(String).join(' ') : String(v);
    return phone ? `${text} ${text.replace(/\D+/g, '')}` : text;
}

export function probeMatches(probe: SearchProbe, row: SearchRow): boolean {
    const v = row.value(probe.field);
    if (v === null || v === undefined || v === '') return false;
    switch (probe.kind) {
        case 'values': {
            const wanted = new Set(probe.values.map(String));
            return Array.isArray(v) ? v.some((x) => wanted.has(String(x))) : wanted.has(String(v));
        }
        case 'number':
            return typeof v === 'number' && v >= probe.min && v < probe.max;
        case 'date': {
            const day = String(v);
            return day >= probe.from && day < probe.to;
        }
        case 'date_md':
            return new RegExp(`^\\d{4}-${probe.md}`).test(String(v));
        case 'instant': {
            const t = instantOf(v);
            return t !== null && t >= Date.parse(probe.from) && t < Date.parse(probe.to);
        }
        case 'instant_md': {
            const t = instantOf(v);
            return t !== null && monthDayIn(new Date(t), probe.timeZone) === probe.md;
        }
    }
}

/** Una fecha y hora guardada (ISO con zona, o «AAAA-MM-DD HH:MM:SS» en UTC) → milisegundos. */
function instantOf(v: unknown): number | null {
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
    const raw = String(v).trim().replace(' ', 'T');
    const t = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`);
    return Number.isNaN(t) ? null : t;
}

const mdFormatters = new Map<string, Intl.DateTimeFormat>();
function monthDayIn(at: Date, timeZone: string): string {
    let f = mdFormatters.get(timeZone);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', { timeZone, month: '2-digit', day: '2-digit' });
        mdFormatters.set(timeZone, f);
    }
    return f.format(at).replace('/', '-');
}

/** El campo de esta fila donde está la parte `part` entera (`word` = `null`) o una de sus palabras. */
export function locateSearch(plan: SearchPlan, row: SearchRow, part: number, word: number | null): number | null {
    const p = plan.parts[part];
    if (!p) return null;
    if (word === null) return p.probes.find((x) => probeMatches(x, row))?.field ?? null;
    const w = p.words[word];
    if (!w) return null;
    const inText = plan.textFields.find((id) => patternOf(w.word).test(fieldText(row, id, plan.phoneFields.includes(id))));
    return inText ?? w.probes.find((x) => probeMatches(x, row))?.field ?? null;
}

export interface SearchExplanation {
    fields: number[];
    /** Coincidió por el número del registro. */
    record: boolean;
    /** Las palabras que esta fila no tiene: si apareció, están en un registro vinculado. */
    missing: Array<{ part: number; words: number[] }>;
}

/**
 * Los campos que explican por qué apareció la fila, sin contar lo que ya se
 * lee en el título (`titleField`): uno por cada parte que el título no cumple.
 */
export function explainSearch(plan: SearchPlan, row: SearchRow, titleField: number | null): SearchExplanation {
    const title = titleField === null ? '' : fieldText(row, titleField, plan.phoneFields.includes(titleField));
    const out: SearchExplanation = { fields: [], record: false, missing: [] };
    const add = (id: number): void => {
        if (id !== titleField && !out.fields.includes(id)) out.fields.push(id);
    };
    plan.parts.forEach((p, part) => {
        const byTitle = (w: string): boolean => title !== '' && patternOf(w).test(title);
        if (p.words.every((w) => byTitle(w.word))) return;
        const whole = locateSearch(plan, row, part, null);
        if (whole !== null) {
            add(whole);
            return;
        }
        if (p.recordId !== null && p.recordId === row.id) {
            out.record = true;
            return;
        }
        const words: number[] = [];
        p.words.forEach((w, i) => {
            if (byTitle(w.word)) return;
            const hit = locateSearch(plan, row, part, i);
            if (hit !== null) add(hit);
            else words.push(i);
        });
        if (words.length > 0) out.missing.push({ part, words });
    });
    return out;
}
