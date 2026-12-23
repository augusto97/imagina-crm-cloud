import {
    isSystemField,
    jsonbKeyForField,
    parseSearch,
    planSearch,
    searchNeedsNames,
    searchTokenPattern,
    searchWordPattern,
    tenantFormatSchema,
    addDaysYmd,
    FALLBACK_TIME_ZONE,
    type PlannedPart,
    type SearchField,
    type SearchFormat,
    type SearchNames,
    type SearchPart,
    type SearchPlan,
    type SearchProbe,
    type TenantFormat,
} from '@imagina-base/shared';
import { eq, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { records, tenants } from '../db/schema';
import { searchDirectory, type DirectoryViewer } from '../tenancy/member-directory';
import { systemFieldExpr } from './computed-sql';

/**
 * WHERE de la búsqueda de registros: el listado, la vista agrupada, el pie de
 * la tabla, el kanban, el calendario, la edición masiva, el export y el
 * buscador de arriba (`record-search.service.ts`).
 *
 * Qué quiere decir lo escrito lo decide shared (`field-types/search-query.ts`),
 * que también lo evalúa en memoria: opciones por su etiqueta, personas y
 * equipos por su nombre, números y fechas como los escribe la empresa, el
 * número del registro y el texto de siempre. Aquí sólo se traduce ese plan:
 *
 *  - Los textos de la fila se juntan en UNA cadena y se comparan contra un
 *    patrón por palabra (`~ ALL (ARRAY[…])`, la cadena se arma una vez por
 *    fila). El patrón lleva las variantes acentuadas dentro de la clase de
 *    cada letra: así no hay que transformar el texto de cada fila — `translate`
 *    o `unaccent` sobre 100k filas costaban 3-15× más (medido: 64 ms vs
 *    200-800 ms).
 *  - Lo que tiene tipo (la opción `paid`, el id de una persona, un rango de
 *    montos o de fechas) va en UN jsonpath por parte: Postgres recorre el
 *    documento una vez y no una por campo (medido con 60k filas: +15-30 ms
 *    contra +90 con una condición SQL por campo).
 *
 * Los patrones y los jsonpath viajan SIEMPRE como parámetros, y dentro del
 * jsonpath nunca va lo que alguien escribió: sólo valores de opciones de la
 * configuración, ids, números y fechas ya leídos (regla de oro nº 4).
 *
 * `fields` son los campos VISIBLES para quien busca (los ocultos no se buscan:
 * sería un oráculo, SEC-25).
 */

/** Lo escrito, ya entendido, con lo que hizo falta traer de la empresa. */
export interface ResolvedSearch {
    parts: SearchPart[];
    names: SearchNames;
    format: TenantFormat;
    timeZone: string;
}

/**
 * Lee la búsqueda con el formato de la empresa y trae los nombres de las
 * personas y equipos que coinciden (los que quien busca puede ver). Dentro de
 * la transacción del llamador; sin nada que buscar, `null` y ninguna consulta.
 */
export async function resolveSearch(
    tx: Tx,
    tenantId: number,
    text: string | undefined,
    fields: readonly SearchField[],
    viewer: DirectoryViewer | undefined,
    opts: { withFormat?: boolean } = {},
): Promise<ResolvedSearch | null> {
    const needle = (text ?? '').trim();
    if (needle === '') return null;
    // Sin una cifra no hay número ni fecha que leer: el formato no cambia nada.
    const format = opts.withFormat === true || /\d/.test(needle) ? await searchFormat(tx, tenantId) : tenantFormatSchema.parse({});
    const timeZone = format.timezone ?? FALLBACK_TIME_ZONE;
    const read: SearchFormat = { numberFormat: format.number_format, dateFormat: format.date_format, timeZone };
    const parts = parseSearch(needle, read);
    if (parts.length === 0) return null;
    const needs = searchNeedsNames(parts, fields);
    const patterns = [...new Set(parts.flatMap((p) => p.words))].map(searchTokenPattern);
    const names = await searchDirectory(tx, tenantId, viewer, patterns, needs);
    return { parts, names, format, timeZone };
}

async function searchFormat(tx: Tx, tenantId: number): Promise<TenantFormat> {
    const [row] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const parsed = tenantFormatSchema.safeParse(((row?.settings ?? {}) as Record<string, unknown>).format ?? {});
    return parsed.success ? parsed.data : tenantFormatSchema.parse({});
}

/** La búsqueda del listado de UNA lista: `undefined` si no hay nada que buscar. */
export async function searchWhere(
    tx: Tx,
    tenantId: number,
    text: string | undefined,
    fields: readonly SearchField[],
    viewer: DirectoryViewer | undefined,
): Promise<SQL | undefined> {
    const search = await resolveSearch(tx, tenantId, text, fields, viewer);
    if (!search) return undefined;
    return compileSearchPlan(
        planSearch(search.parts, fields, { names: search.names, timeZone: search.timeZone }),
        { description: true },
    );
}

/** `searchWhere` de una lista, una sola vez por texto (la página, el total y el pie comparten el contexto). */
export type SearchWhere = (text: string | undefined) => Promise<SQL | undefined>;

export function searchWhereFor(
    tx: Tx,
    tenantId: number,
    fields: readonly SearchField[],
    viewer: DirectoryViewer | undefined,
): SearchWhere {
    const seen = new Map<string, Promise<SQL | undefined>>();
    return (text) => {
        const key = text ?? '';
        let where = seen.get(key);
        if (!where) {
            where = searchWhere(tx, tenantId, text, fields, viewer);
            seen.set(key, where);
        }
        return where;
    };
}

/** El plan → una condición sobre `records`. */
export function compileSearchPlan(plan: SearchPlan, opts: { description: boolean }): SQL {
    const hasDigits = plan.parts.some((p) => p.words.some((w) => /\d/.test(w.word)));
    const blob = textBlob(plan, opts.description, hasDigits);
    // Lo que sólo puede estar en los textos, junto y primero: la cadena de la
    // fila se arma una vez y descarta casi todo antes de mirar lo demás.
    const plain: string[] = [];
    const typed: SQL[] = [];
    for (const part of plan.parts) {
        if (isPlain(part)) plain.push(...part.words.map((w) => searchWordPattern(w.word)));
        else typed.push(partSql(part, blob));
    }
    const all = [...(plain.length > 0 ? [matchesAll(blob, plain)] : []), ...typed];
    return all.length === 0 ? sql`false` : sql`(${sql.join(all, sql` AND `)})`;
}

function isPlain(part: PlannedPart): boolean {
    return part.recordId === null && part.probes.length === 0 && part.words.every((w) => w.probes.length === 0);
}

function partSql(part: PlannedPart, blob: SQL): SQL {
    const whole: SQL[] = part.recordId !== null ? [sql`${records.id} = ${part.recordId}`] : [];
    const texts: SQL[] = [];
    const only = part.words.length === 1 ? part.words[0]! : null;
    if (only) {
        // Una sola palabra: sus opciones y personas van en el mismo jsonpath.
        whole.push(...probesSql([...part.probes, ...only.probes]));
        texts.push(matchesAll(blob, [searchWordPattern(only.word)]));
    } else {
        whole.push(...probesSql(part.probes));
        const plain = part.words.filter((w) => w.probes.length === 0).map((w) => searchWordPattern(w.word));
        if (plain.length > 0) texts.push(matchesAll(blob, plain));
        for (const w of part.words) {
            if (w.probes.length === 0) continue;
            texts.push(sql`(${sql.join([...probesSql(w.probes), matchesAll(blob, [searchWordPattern(w.word)])], sql` OR `)})`);
        }
    }
    const text = texts.length === 1 ? texts[0]! : sql`(${sql.join(texts, sql` AND `)})`;
    return sql`(${sql.join([...whole, text], sql` OR `)})`;
}

function matchesAll(blob: SQL, patterns: readonly string[]): SQL {
    return sql`${blob} ~ ALL (ARRAY[${sql.join(patterns.map((p) => sql`${p}`), sql`, `)}]::text[])`;
}

/** `data->>'f12'`, con la clave como literal (sale de un id, nunca del usuario). */
function textOf(fieldId: number): SQL {
    return sql`(${records.data} ->> ${keyLiteral(fieldId)})`;
}

function keyLiteral(fieldId: number): SQL {
    if (!Number.isSafeInteger(fieldId) || fieldId <= 0) throw new Error('Clave de campo inválida');
    return sql.raw(`'${jsonbKeyForField(fieldId)}'`);
}

/**
 * Los textos de la fila en una cadena. Teléfono: además del texto, sólo sus
 * dígitos («3001112233» encuentra un «300 111 2233» cargado a mano).
 */
function textBlob(plan: SearchPlan, description: boolean, hasDigits: boolean): SQL {
    const parts: SQL[] = plan.textFields.map(textOf);
    if (description) parts.push(sql`${records.descriptionText}`);
    if (hasDigits) for (const id of plan.phoneFields) parts.push(sql`regexp_replace(${textOf(id)}, '[^0-9]+', '', 'g')`);
    return parts.length === 0 ? sql`''` : sql`concat_ws(' ', ${sql.join(parts, sql`, `)})`;
}

/** Con más valores que éstos un `IN` (que Postgres busca con hash) gana a la cadena de comparaciones. */
const PATH_VALUES_MAX = 12;

function probesSql(probes: readonly SearchProbe[]): SQL[] {
    const paths: string[] = [];
    const out: SQL[] = [];
    for (const p of probes) {
        const path = pathOf(p);
        if (path !== null) paths.push(path);
        else out.push(probeSql(p));
    }
    if (paths.length === 1) out.unshift(sql`${records.data} @? ${`$ ? (${paths[0]})`}::jsonpath`);
    else if (paths.length > 1) out.unshift(sql`${records.data} @? ${`$ ? (${paths.map((x) => `(${x})`).join(' || ')})`}::jsonpath`);
    return out;
}

/** La expresión de una columna de sistema (`created_by`, `updated_at`…); `null` = el valor vive en `data`. */
function systemColumn(type: string): SQL | null {
    return isSystemField(type) ? systemFieldExpr(type) : null;
}

/**
 * La condición como filtro de jsonpath sobre `data` (`null` = no se puede
 * expresar ahí). Un valor de otro tipo no da error: simplemente no coincide.
 */
function pathOf(p: SearchProbe): string | null {
    if (systemColumn(p.type) !== null) return null;
    const at = `@.${jsonbKeyForField(p.field)}`;
    switch (p.kind) {
        case 'values':
            if (p.values.length > PATH_VALUES_MAX && p.type !== 'team') return null;
            return p.values
                .flatMap((v) => (typeof v === 'number' ? [`${at} == ${v}`, `${at} == "${v}"`] : [`${at} == ${JSON.stringify(v)}`]))
                .join(' || ');
        case 'number':
            return `${at} >= ${p.min} && ${at} < ${p.max}`;
        case 'date':
            return `${at} >= "${p.from}" && ${at} < "${p.to}"`;
        case 'date_md':
            return `${at} like_regex "^[0-9]{4}-${p.md}"`;
        default:
            return null;
    }
}

function probeSql(p: SearchProbe): SQL {
    const column = systemColumn(p.type);
    switch (p.kind) {
        case 'values': {
            if (column !== null) return sql`${column} IN (${sql.join(p.values.map((v) => sql`${Number(v)}`), sql`, `)})`;
            const list = sql.join(p.values.map((v) => sql`${String(v)}`), sql`, `);
            if (p.type === 'multi_select') return sql`(${records.data} -> ${keyLiteral(p.field)}) ?| ARRAY[${list}]::text[]`;
            return sql`${textOf(p.field)} IN (${list})`;
        }
        case 'instant': {
            if (column !== null) return sql`(${column} >= ${p.from}::timestamptz AND ${column} < ${p.to}::timestamptz)`;
            // El texto acota (con dos días de margen vale cualquier zona) y sólo
            // lo que cae cerca se lee como fecha: leerla en cada fila es lo caro.
            const text = sql`${textOf(p.field)} COLLATE "C"`;
            const near = sql`${text} >= ${addDaysYmd(p.from.slice(0, 10), -2)} AND ${text} < ${addDaysYmd(p.to.slice(0, 10), 2)}`;
            const at = instantOf(p.field);
            return sql`(${near} AND ${at} >= ${p.from}::timestamptz AND ${at} < ${p.to}::timestamptz)`;
        }
        case 'instant_md': {
            const at = column === null ? instantOf(p.field) : column;
            const same = sql`to_char(${at} AT TIME ZONE ${p.timeZone}, 'MM-DD') = ${p.md}`;
            if (column !== null) return same;
            const days = [-2, -1, 0, 1, 2].map((d) => sql`${addDaysYmd(`2024-${p.md}`, d).slice(5)}`);
            return sql`(substr(${textOf(p.field)}, 6, 5) IN (${sql.join(days, sql`, `)}) AND ${same})`;
        }
        default:
            // number / date / date_md siempre salen por jsonpath.
            return sql`false`;
    }
}

/** La fecha y hora guardada, tolerante a un valor que no lo es (v0.1.286). */
function instantOf(fieldId: number): SQL {
    const text = textOf(fieldId);
    return sql`(CASE WHEN pg_input_is_valid(${text}, 'timestamptz') THEN ${text}::timestamptz END)`;
}
