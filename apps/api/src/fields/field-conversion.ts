import {
    buildMemberLookup,
    buildTeamLookup,
    coerceTextToFieldValue,
    fieldConversionFit,
    foldSearchText,
    formatDuration,
    formatEmailFieldValue,
    formatPhone,
    formatYmd,
    isNullish,
    jsonbKeyForField,
    normalizeDateString,
    resolveOptionValue,
    tenantFormatSchema,
    validateFieldValue,
    zonedDayAndMinute,
    zonedInstant,
    type FieldConvertPreview,
    type FieldType,
    type TenantFormat,
} from '@imagina-base/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { memberships, records, teams, tenants, users } from '../db/schema';

/**
 * Conversión de los valores guardados al cambiar el tipo de un campo.
 *
 * v0.1.525 — vivía en `fields.service.ts`. `convertFieldValue` es el ÚNICO
 * convertidor: lo usan el cambio de tipo (que escribe) y la vista previa (que
 * sólo cuenta), así lo que se anuncia es exactamente lo que pasa.
 */

/** Lo que hace falta saber para leer y escribir los valores de esta conversión. */
export interface ConversionContext {
    /** Config del campo ANTES de convertir (las etiquetas de sus opciones). */
    fromConfig: Record<string, unknown>;
    /** Config con la que queda (opciones, estrellas, país…). */
    toConfig: Record<string, unknown>;
    format: TenantFormat;
    /** id → nombre de los miembros. */
    userNames: ReadonlyMap<number, string>;
    /** Nombre o correo → id de un miembro. */
    members: ReadonlyMap<string, number>;
    teamNames: ReadonlyMap<number, string>;
    /** Nombre → id de un equipo. */
    teams: ReadonlyMap<string, number>;
}

export interface ConvertedValue {
    /** `null` = no encaja: la celda queda vacía. */
    value: unknown;
    /** Se conserva, pero pierde una parte (la hora, los decimales, las demás opciones). */
    reduced: boolean;
}

const LOST: ConvertedValue = { value: null, reduced: false };

/** Convierte UN valor guardado; `null` si no encaja en el tipo nuevo (jamás un dato con el tipo equivocado). */
export function convertFieldValue(from: FieldType, to: FieldType, raw: unknown, ctx: ConversionContext): ConvertedValue {
    if (isNullish(raw) || fieldConversionFit(from, to) === 'none') return LOST;
    // v0.1.300 — sin las reglas: convertir conserva lo que se puede convertir; una
    // validación nueva no vacía datos viejos (se exige al editarlos).
    const spec = { type: to, config: { ...ctx.toConfig, validation: undefined }, is_required: false };
    for (const candidate of bridgeCandidates(from, to, raw, ctx)) {
        if (candidate === null) continue;
        const res = validateFieldValue(spec, candidate.value);
        if (!res.ok || res.value === null || res.value === undefined) continue;
        // El validador redondea estrellas y minutos.
        const rounded = typeof candidate.value === 'number' && typeof res.value === 'number' && candidate.value !== res.value;
        return { value: res.value, reduced: candidate.reduced === true || rounded };
    }
    return LOST;
}

type Candidate = { value: unknown; reduced?: boolean } | null;

/**
 * El valor con la forma que espera el validador del tipo nuevo. Más de un
 * candidato sólo para una opción: primero su etiqueta (lo que se lee) y, si no
 * encaja, su valor interno.
 */
function bridgeCandidates(from: FieldType, to: FieldType, raw: unknown, ctx: ConversionContext): Candidate[] {
    if (to === 'text' || to === 'long_text') return [asCandidate(readableValue(from, raw, ctx))];
    if (to === 'select' || to === 'multi_select') return [toOptions(from, to, raw, ctx)];

    if (from === 'text' || from === 'long_text') return [fromText(to, String(raw), ctx)];
    if (from === 'select' || from === 'multi_select') {
        const items = Array.isArray(raw) ? raw : [raw];
        const first = items[0];
        const more = items.length > 1;
        return [optionLabel(ctx.fromConfig, first), String(first)].map((text) => {
            const c = fromText(to, text, ctx);
            return c && more ? { ...c, reduced: true } : c;
        });
    }
    if (from === 'date' && to === 'datetime') {
        // La medianoche de la EMPRESA: con la del servidor el día se corría.
        return [typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw) ? { value: zonedInstant(raw.slice(0, 10), timeZoneOf(ctx)).toISOString() } : null];
    }
    if (from === 'datetime' && to === 'date') {
        const at = instantOf(raw);
        if (at === null) return [null];
        // El día en el reloj de la empresa, no el de Greenwich.
        const local = zonedDayAndMinute(at, timeZoneOf(ctx));
        return [{ value: local.ymd, reduced: local.minute !== 0 }];
    }
    if (from === 'email' && to === 'url') return [{ value: `mailto:${String(raw)}` }];
    if (from === 'url' && to === 'email') return [{ value: String(raw).replace(/^mailto:/i, '').replace(/\?.*$/, '') }];
    if (from === 'phone' || to === 'user') return [fromText(to, String(raw), ctx)];
    if (to === 'checkbox') return [{ value: raw, reduced: raw !== 0 && raw !== 1 }];
    if (to === 'phone') return [{ value: String(raw) }];
    return [{ value: raw }];
}

function asCandidate(text: string | null): Candidate {
    return text === null ? null : { value: text };
}

function timeZoneOf(ctx: ConversionContext): string {
    return ctx.format.timezone ?? 'UTC';
}

/** Un «fecha y hora» guardado (los viejos sin zona están en UTC). */
function instantOf(raw: unknown): Date | null {
    if (typeof raw !== 'string') return null;
    const at = new Date(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`);
    return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * v0.1.255 — el valor como lo LEE la persona: la etiqueta de la opción (no
 * `pendiente_pago`), el nombre de la persona (no `3`), Sí/No, «1h 30m», la fecha
 * con el formato de la empresa. Es lo que se escribe al pasar a texto o a
 * opciones, y lo que se muestra de ejemplo.
 */
export function readableValue(from: FieldType, raw: unknown, ctx: ConversionContext): string | null {
    switch (from) {
        case 'checkbox':
            return raw === true || raw === 1 || raw === 'true' || raw === '1' ? 'Sí' : 'No';
        case 'user': {
            const id = Number(raw);
            return (Number.isInteger(id) && ctx.userNames.get(id)) || String(raw);
        }
        case 'team':
            return (Array.isArray(raw) ? raw : [raw]).map((id) => ctx.teamNames.get(Number(id)) ?? String(id)).join(', ');
        case 'select':
        case 'multi_select':
            return (Array.isArray(raw) ? raw : [raw]).map((v) => optionLabel(ctx.fromConfig, v)).join(', ');
        case 'phone':
            return typeof raw === 'string' ? formatPhone(raw) : String(raw);
        case 'duration':
            return formatDuration(raw);
        case 'percent':
            return typeof raw === 'number' ? `${raw}%` : String(raw);
        case 'date':
            return typeof raw === 'string' ? formatYmd(raw, ctx.format.date_format) : String(raw);
        case 'datetime':
            return formatEmailFieldValue({ type: 'datetime' } as never, raw, ctx.format);
        default:
            return typeof raw === 'object' ? null : String(raw);
    }
}

function optionLabel(config: Record<string, unknown>, value: unknown): string {
    const options = config.options;
    if (Array.isArray(options)) {
        for (const o of options) {
            if (o && typeof o === 'object' && String((o as { value?: unknown }).value) === String(value)) {
                const label = (o as { label?: unknown }).label;
                if (typeof label === 'string' && label !== '') return label;
            }
        }
    }
    return String(value);
}

function optionValues(config: Record<string, unknown>): Set<string> {
    const options = Array.isArray(config.options) ? config.options : [];
    return new Set(options.map((o) => String((o as { value?: unknown } | null)?.value ?? '')));
}

function toOptions(from: FieldType, to: 'select' | 'multi_select', raw: unknown, ctx: ConversionContext): Candidate {
    // Entre selecciones se conservan los valores internos.
    if (from === 'select' || from === 'multi_select') {
        const items = (Array.isArray(raw) ? raw : [raw]).map(String);
        return to === 'multi_select' ? { value: items } : { value: items[0], reduced: items.length > 1 };
    }
    const text = readableValue(from, raw, ctx);
    if (text === null) return null;
    const known = optionValues(ctx.toConfig);
    // El texto exacto manda (las opciones que se crean solas son esos textos);
    // si las opciones las escribió la persona, «Al día» encuentra `al_dia`.
    if (known.has(text)) return { value: to === 'multi_select' ? [text] : text };
    const field = { type: to, config: ctx.toConfig };
    const whole = resolveOptionValue(text.trim(), field);
    if (to === 'select') return { value: whole };
    if (known.has(whole)) return { value: [whole] };
    return { value: coerceTextToFieldValue(text, field) };
}

/** Un número escrito por una persona, con su moneda si la tiene. «Apto 301» no lo es. */
const NUMBER_TEXT =
    /^\(?\s*[-+]?\s*(?:(?:[A-Z]{2,3}|US)?\s?[$€£¥₡₲₱]|COP|USD|EUR|MXN|PEN|CLP|ARS|BRL|UYU|PYG|BOB|CRC|GTQ|HNL|NIO|DOP|GBP)?\s*[-+]?\s*\d[\d.,\s\u00a0\u202f']*(?:[$€£%]|COP|USD|EUR|MXN|PEN|CLP|ARS|BRL|UYU|PYG|BOB|CRC|GTQ|HNL|NIO|DOP|GBP)?\s*\)?$/i;
/** Miles de a tres («1.500.000») o un solo decimal: «192.168.1.1» y «1.2.3» no son números. */
const NUMBER_GROUPS = /^\D*(?:\d{1,3}(?:([.,\s\u00a0\u202f'])\d{3})(?:\1\d{3})*(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\D*$/;
/** Una fecha escrita con números. Sin esto, «Cliente 5» se leía como mayo de 2001. */
const DATE_TEXT = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))(?!\d)/;
const RATING_TEXT = /^(?:[★⭐☆\s]+|\d+(?:[.,]\d+)?(?:\s*(?:\/|de)\s*\d+)?)$/i;
/** Un teléfono dentro de un texto: 7 dígitos o más, con sus signos. */
const PHONE_IN_TEXT = /\+?\(?\d[\d\s().-]{5,}\d/;

/**
 * Un TEXTO al tipo nuevo, leído como en la importación y el pegado (separadores
 * y orden de fecha de la empresa: «1.500.000» es un millón y medio) pero sin
 * adivinar: aquí se reescribe una columna entera y no se puede deshacer.
 */
function fromText(to: FieldType, raw: string, ctx: ConversionContext): Candidate {
    const text = raw.trim();
    if (text === '') return null;
    const field = { type: to, config: ctx.toConfig };
    const opts = {
        numberFormat: ctx.format.number_format,
        dateFormat: ctx.format.date_format,
        timeZone: timeZoneOf(ctx),
        strictBoolean: true,
    };
    switch (to) {
        case 'number':
        case 'currency':
        case 'percent':
            if (NUMBER_TEXT.test(text) && NUMBER_GROUPS.test(text)) return { value: coerceTextToFieldValue(text, field, opts) };
            // «1e5»: lo que ya se aceptaba como número.
            return Number.isFinite(Number(text)) ? { value: Number(text) } : null;
        case 'rating':
            return RATING_TEXT.test(text) ? { value: coerceTextToFieldValue(text, field, opts) } : null;
        case 'date':
        case 'datetime':
            if (!DATE_TEXT.test(text)) return null;
            return { value: normalizeDateString(text, to, opts), reduced: to === 'date' && /\d:\d{2}/.test(text) };
        case 'phone': {
            const found = PHONE_IN_TEXT.exec(text)?.[0] ?? null;
            if (found === null) return /[a-záéíóúñ]/i.test(text) ? null : { value: text };
            return { value: found, reduced: /[a-záéíóúñ0-9]/i.test(text.replace(found, '')) };
        }
        case 'user': {
            // Por nombre o correo; un «5» suelto no es la persona número 5.
            const id = ctx.members.get(text.toLowerCase()) ?? ctx.members.get(foldSearchText(text));
            return id === undefined ? null : { value: id };
        }
        case 'team': {
            const ids = text
                .split(/[,;\n]/)
                .map((p) => p.trim())
                .filter((p) => p !== '')
                .map((p) => ctx.teams.get(p.toLowerCase()) ?? ctx.teams.get(foldSearchText(p)));
            return ids.some((id) => id === undefined) ? null : { value: ids };
        }
        default:
            // casilla, duración, correo, enlace
            return { value: coerceTextToFieldValue(text, field, opts) };
    }
}

// ─── Base de datos ───────────────────────────────────────────────────────

export const CONVERT_BATCH = 1000;
/** La vista previa sólo lee: páginas más grandes, menos idas a la base. */
const PREVIEW_BATCH = 5000;
/** Tope de la vista previa: 100.000 valores son ~1 s; más allá se avisa que es una parte. */
export const PREVIEW_MAX_VALUES = 100_000;
/** Cuántas opciones se crean solas al pasar a una selección (las más usadas). */
const AUTO_OPTIONS = 200;

/** Personas, equipos y formato: sólo se consulta lo que esta conversión usa. */
export async function loadConversionContext(
    tx: Tx,
    tenantId: number,
    from: FieldType,
    to: FieldType,
    fromConfig: Record<string, unknown>,
    toConfig: Record<string, unknown>,
): Promise<ConversionContext> {
    const [tenant] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const parsed = tenantFormatSchema.safeParse(((tenant?.settings ?? {}) as Record<string, unknown>).format ?? {});
    const people = from === 'user' || to === 'user'
        ? await tx
              .select({ id: users.id, name: users.name, email: users.email })
              .from(memberships)
              .innerJoin(users, eq(users.id, memberships.userId))
              .where(eq(memberships.tenantId, tenantId))
        : [];
    const teamRows = from === 'team' || to === 'team'
        ? await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tenantId, tenantId))
        : [];
    return {
        fromConfig,
        toConfig,
        format: parsed.success ? parsed.data : tenantFormatSchema.parse({}),
        userNames: new Map(people.map((u) => [u.id, (u.name ?? '').trim() || u.email])),
        members: buildMemberLookup(people),
        teamNames: new Map(teamRows.map((t) => [t.id, t.name])),
        teams: buildTeamLookup(teamRows),
    };
}

/**
 * Las opciones con las que queda la selección cuando no se mandó ninguna: las
 * del campo si ya era una selección (con sus etiquetas y colores) o una por
 * cada valor que ya hay, así nada se pierde. Nacen del TEXTO que la persona
 * leía (una casilla da Sí/No, una persona su nombre), no del valor guardado.
 */
export async function withConversionOptions(
    tx: Tx,
    scope: { tenantId: number; listId: number; fieldId: number },
    from: FieldType,
    to: FieldType,
    ctx: ConversionContext,
): Promise<ConversionContext> {
    if (to !== 'select' && to !== 'multi_select') return ctx;
    if (Array.isArray(ctx.toConfig.options) && ctx.toConfig.options.length > 0) return ctx;
    const own = ctx.fromConfig.options;
    if ((from === 'select' || from === 'multi_select') && Array.isArray(own)) {
        return { ...ctx, toConfig: { ...ctx.toConfig, options: own } };
    }
    const values = await distinctValues(tx, scope);
    const texts = new Set<string>();
    for (const v of values) {
        const text = readableValue(from, v, ctx);
        // 190 = el largo máximo de una opción (un párrafo no es una opción).
        if (text !== null && text.trim() !== '' && text.length <= 190) texts.add(text);
    }
    return { ...ctx, toConfig: { ...ctx.toConfig, options: [...texts].map((v) => ({ value: v, label: v })) } };
}

/**
 * Valores distintos del campo, los más usados primero: si hay más de los que
 * entran, quedan afuera los raros (y siempre los mismos: la vista previa y la
 * conversión arman las mismas opciones). Con su tipo (`->`, no `->>`): un 50 %
 * se leía «50» para armar la opción y «50%» para buscarla, y se perdía.
 */
async function distinctValues(tx: Tx, scope: { tenantId: number; listId: number; fieldId: number }): Promise<unknown[]> {
    const key = jsonbKeyForField(scope.fieldId);
    const rows = await tx
        .select({ v: sql<unknown>`${records.data} -> ${key}`, n: sql<number>`count(*)::int` })
        .from(records)
        .where(liveValues(scope, key))
        .groupBy(sql`1`)
        .orderBy(sql`2 desc, 1`)
        .limit(AUTO_OPTIONS);
    return rows.map((r) => r.v).filter((v) => !isNullish(v));
}

function liveValues(scope: { tenantId: number; listId: number }, key: string) {
    return and(
        eq(records.tenantId, scope.tenantId),
        eq(records.listId, scope.listId),
        isNull(records.deletedAt),
        // Forma función de `data ? key` — el operador `?` choca con los
        // placeholders de algunos drivers.
        sql`jsonb_exists(${records.data}, ${key})`,
    );
}

/** Los valores guardados del campo, por páginas (sólo ese valor, no el `data` entero de cada fila). */
async function* storedValues(
    tx: Tx,
    scope: { tenantId: number; listId: number; fieldId: number },
    size: number,
): AsyncGenerator<Array<{ id: number; raw: unknown }>> {
    const key = jsonbKeyForField(scope.fieldId);
    let cursor = 0;
    for (;;) {
        const batch = await tx
            .select({ id: records.id, raw: sql<unknown>`${records.data} -> ${key}` })
            .from(records)
            .where(and(liveValues(scope, key), sql`${records.id} > ${cursor}`))
            .orderBy(records.id)
            .limit(size);
        if (batch.length === 0) return;
        cursor = batch[batch.length - 1]!.id;
        yield batch;
        if (batch.length < size) return;
    }
}

/**
 * Migra los valores existentes al tipo nuevo, por lotes dentro de la MISMA tx
 * del cambio de schema. Lo que no encaja se LIMPIA (la celda queda vacía —
 * jamás datos corruptos con el tipo equivocado).
 */
export async function migrateFieldData(
    tx: Tx,
    scope: { tenantId: number; listId: number; fieldId: number },
    from: FieldType,
    to: FieldType,
    ctx: ConversionContext,
): Promise<void> {
    const key = jsonbKeyForField(scope.fieldId);
    for await (const batch of storedValues(tx, scope, CONVERT_BATCH)) {
        const changes: Array<{ id: number; del: boolean; val?: unknown }> = [];
        for (const { id, raw } of batch) {
            if (raw === null || raw === undefined) continue;
            const next = convertFieldValue(from, to, raw, ctx).value;
            // Solo escribimos si el valor CAMBIA (la mayoría de conversiones
            // compatibles —ej. text→select con options de los valores— no
            // tocan ninguna fila).
            if (JSON.stringify(next) === JSON.stringify(raw)) continue;
            changes.push(next === null ? { id, del: true } : { id, del: false, val: next });
        }
        // UNA sentencia por lote (antes, un UPDATE por fila: 100k registros
        // eran 100k idas a la base y la conversión tardaba minutos).
        if (changes.length > 0) {
            await tx.execute(sql`
                UPDATE records AS r
                SET data = CASE WHEN v.del THEN r.data - ${key}::text ELSE jsonb_set(r.data, ARRAY[${key}::text], v.val) END,
                    updated_at = now()
                FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS v(id bigint, del boolean, val jsonb)
                WHERE r.tenant_id = ${scope.tenantId} AND r.list_id = ${scope.listId} AND r.id = v.id`);
        }
    }
}

/** Va contando qué se conserva y qué no (hasta 3 ejemplos distintos de cada cosa). */
export class ConversionTally {
    private kept = 0;
    private emptied = 0;
    private reduced = 0;
    private readonly lostExamples = new Set<string>();
    private readonly reducedExamples = new Set<string>();

    get total(): number {
        return this.kept + this.emptied;
    }

    add(result: ConvertedValue, readable: () => string | null): void {
        if (result.value === null || result.value === undefined) {
            this.emptied++;
            addExample(this.lostExamples, readable);
            return;
        }
        this.kept++;
        if (!result.reduced) return;
        this.reduced++;
        addExample(this.reducedExamples, readable);
    }

    result(partial: boolean): FieldConvertPreview {
        return {
            total: this.total,
            kept: this.kept,
            emptied: this.emptied,
            emptied_examples: [...this.lostExamples],
            reduced: this.reduced,
            reduced_examples: [...this.reducedExamples],
            partial,
        };
    }
}

function addExample(into: Set<string>, readable: () => string | null): void {
    if (into.size >= 3) return;
    const text = (readable() ?? '').replace(/\s+/g, ' ').trim();
    if (text !== '') into.add(text.length > 40 ? `${text.slice(0, 39)}…` : text);
}

/** Cuenta, sin escribir nada, qué haría `migrateFieldData` con los mismos argumentos. */
export async function previewFieldData(
    tx: Tx,
    scope: { tenantId: number; listId: number; fieldId: number },
    from: FieldType,
    to: FieldType,
    ctx: ConversionContext,
    max = PREVIEW_MAX_VALUES,
): Promise<FieldConvertPreview> {
    const tally = new ConversionTally();
    for await (const batch of storedValues(tx, scope, Math.min(PREVIEW_BATCH, max))) {
        for (const { raw } of batch) {
            if (isNullish(raw)) continue;
            const result = convertFieldValue(from, to, raw, ctx);
            // Una casilla sin marcar no es un dato que se pierda.
            if (raw === false && result.value === null) continue;
            if (tally.total >= max) return tally.result(true);
            tally.add(result, () => readableValue(from, raw, ctx));
        }
    }
    return tally.result(false);
}
