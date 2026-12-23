import { FormulaErrorValue } from '@/lib/formulaError';
import { getBootData } from '@/lib/boot';
import { CLOUD_WIRED } from '@/lib/cloudFeatures';
import { appFetch, failureText, readJson } from '@/lib/http';
import { rtOriginHeaders } from '@/lib/rtOrigin';

/**
 * Error tipado que devuelve la REST API. Mapea el shape estándar:
 *
 *     { code, message, data: { status, errors? } }
 */
export class ApiError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly errors: Record<string, string>;

    constructor(message: string, status: number, code: string, errors: Record<string, string> = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.errors = errors;
    }
}

export interface SlugRenamedHint {
    old: string;
    new: string;
}

export interface ApiResponse<T> {
    data: T;
    meta?: Record<string, unknown>;
    slugRenamed?: SlugRenamedHint;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
    query?: Record<string, unknown>;
    body?: unknown;
    signal?: AbortSignal;
    /**
     * v0.1.339 — Tipo de contenido propio (el cuerpo sigue siendo JSON). Lo usa
     * «Crear desde un archivo», cuyas rutas aceptan un cuerpo más grande que el
     * resto del API (ver `FILE_IMPORT_CONTENT_TYPE`).
     */
    contentType?: string;
}

function buildUrl(path: string, query?: Record<string, unknown>): string {
    const boot = getBootData();
    const base = boot.restRoot.replace(/\/$/, '');
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    let url = `${base}${cleanPath}`;

    if (!query) return url;

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        appendParam(params, key, value);
    }

    const qs = params.toString();
    if (qs) {
        url += url.includes('?') ? '&' : '?';
        url += qs;
    }
    return url;
}

function serializeParam(value: unknown): string {
    if (typeof value === 'boolean') return value ? '1' : '0';
    if (Array.isArray(value)) return value.map(String).join(',');
    return String(value);
}

/**
 * Serializa recursivamente cada par key/value al estilo PHP/WP-REST,
 * soportando anidamiento arbitrario:
 *   { filter: { field_5: { eq: 'won' } } } → filter[field_5][eq]=won
 *
 * Antes esta función solo manejaba UN nivel — el segundo nivel
 * (`{eq: 'won'}`) terminaba como `String(obj)` = `"[object Object]"`,
 * lo que rompía TODOS los filtros silenciosamente.
 */
function appendParam(params: URLSearchParams, key: string, value: unknown): void {
    if (value === undefined || value === null) return;

    if (typeof value === 'object' && !Array.isArray(value)) {
        for (const [innerKey, innerValue] of Object.entries(value as Record<string, unknown>)) {
            appendParam(params, `${key}[${innerKey}]`, innerValue);
        }
        return;
    }

    params.append(key, serializeParam(value));
}

export function parseSlugRename(header: string | null): SlugRenamedHint | undefined {
    if (!header) return undefined;
    const out: Partial<SlugRenamedHint> = {};
    for (const part of header.split(',')) {
        const [k, v] = part.split('=');
        if (k && v) {
            const key = k.trim();
            const val = v.trim();
            if (key === 'old') out.old = val;
            if (key === 'new') out.new = val;
        }
    }
    return out.old !== undefined && out.new !== undefined ? (out as SlugRenamedHint) : undefined;
}

// --- Adaptación de shape al backend NestJS (Imagina Base) -------------------
// La UI heredada del fork y el backend no comparten exactamente el mismo
// shape. Estas funciones traducen en el transporte: envelope inconsistente,
// record `data`↔`fields`, paginación cursor→página y body `{fields}`→`{data}`.

/** ¿El path apunta al recurso records (listado o item), no bulk/groups? */
export function recordsPathKind(path: string): 'list' | 'item' | null {
    if (/\/lists\/[^/]+\/records\/\d+$/.test(path)) return 'item';
    if (/\/lists\/[^/]+\/records$/.test(path)) return 'list';
    return null;
}

/** C6 — `POST /lists/:l/records/from-template` (alta desde una plantilla de registro). */
const FROM_TEMPLATE_RE = /\/lists\/[^/]+\/records\/from-template$/;

/** Segmento `:listIdOrSlug` de un path `/lists/<key>/...`. */
export function listKeyFromPath(path: string): string | null {
    const m = path.match(/\/lists\/([^/]+)/);
    return m?.[1] ?? null;
}

const CLOUD_RECORDS_MAX_LIMIT = 200; // espejo de MAX_RECORDS_LIMIT del backend.

/**
 * Traduce la query de listado de records de la UI (por página: `per_page`/`page`)
 * a la del backend (`limit`, máx 200, + `page`). Deja pasar el resto de la
 * query (filter_tree, sort, search…).
 *
 * v0.1.187 — `page` VIAJA: el backend pagina por offset y devuelve el total
 * real. Antes se descartaba ("la paginación cursor completa llega en una
 * etapa posterior", que nunca llegó): la tabla mostraba sólo la primera
 * tanda de 200 y decía "200 registros" con 2.500 importados.
 */
export function cloudRecordsQuery(query?: Record<string, unknown>): Record<string, unknown> | undefined {
    if (!query) return query;
    const { per_page, page, limit, ...rest } = query;
    const desired = Number(per_page ?? limit ?? 0);
    const out: Record<string, unknown> = { ...rest };
    if (Number.isFinite(desired) && desired > 0) {
        out.limit = Math.min(desired, CLOUD_RECORDS_MAX_LIMIT);
    }
    const pageNum = Number(page ?? 0);
    if (Number.isInteger(pageNum) && pageNum > 0) out.page = pageNum;
    return out;
}

/**
 * Meta de paginación para la UI a partir de la respuesta del backend. Con
 * `page` el backend manda el total real; sin él (subtareas, pickers) se sirve
 * la tanda tal cual como una sola página.
 */
export function cloudRecordsMeta(
    backendMeta: Record<string, unknown> | undefined,
    rowCount: number,
): { page: number; per_page: number; total: number; total_pages: number; next_cursor: unknown } {
    const total = typeof backendMeta?.total === 'number' ? backendMeta.total : null;
    if (total !== null) {
        const perPage = typeof backendMeta?.per_page === 'number' && backendMeta.per_page > 0
            ? backendMeta.per_page
            : Math.max(1, rowCount);
        return {
            page: typeof backendMeta?.page === 'number' ? backendMeta.page : 1,
            per_page: perPage,
            total,
            total_pages: typeof backendMeta?.total_pages === 'number'
                ? backendMeta.total_pages
                : Math.max(1, Math.ceil(total / perPage)),
            next_cursor: backendMeta?.next_cursor ?? null,
        };
    }
    return { page: 1, per_page: rowCount, total: rowCount, total_pages: 1, next_cursor: backendMeta?.next_cursor ?? null };
}

/**
 * Mapa de traducción de claves de un record para una lista. El backend keyea
 * los valores por `f{field_id}` (ADR-S02, verdad interna); la UI del fork los
 * consume por SLUG (`row.fields[field.slug]`). Guardamos ambos sentidos.
 */
export interface FieldKeyMap {
    toSlug: Record<string, string>; // f{id} → slug
    toFid: Record<string, string>; // slug → f{id}
}

// Cache por lista (clave = segmento del path, id o slug). Se puebla desde las
// respuestas del endpoint `/fields` (que la UI siempre carga) y, como respaldo,
// con un fetch on-demand. Se refresca en cada GET de fields → nunca queda stale.
//
// v0.1.286 — la clave lleva el TENANT: con el cambio de empresa, la lista
// `clientes` de una empresa no puede usar el mapa de la `clientes` de otra. Y
// un mismo mapa se guarda bajo el id Y el slug de la lista (los campos traen
// `list_id`): así un listado pedido por id no vuelve a pedir los campos que ya
// llegaron por slug.
const fieldMaps = new Map<string, FieldKeyMap>();
// De qué lista es cada mapa: el de un slug y el del id pueden ser objetos
// distintos (llegaron en respuestas distintas de `/fields`), y un campo nuevo
// tiene que llegar a los dos.
const mapListIds = new WeakMap<FieldKeyMap, number>();

function fieldMapKey(listKey: string): string {
    return `${getBootData().tenantId ?? 0}:${listKey}`;
}

function storeFieldMap(listKey: string, fields: unknown): FieldKeyMap {
    const map = buildFieldMap(fields);
    // v0.1.525 — una lista recién creada todavía no tiene campos: guardar ese
    // mapa vacío dejaba sin traducir los que se creaban después (sin campos no
    // se sabe de qué lista es, y `rememberFieldKey` no lo encontraba): los
    // registros nuevos se veían todos en «—» hasta recargar.
    if (Object.keys(map.toSlug).length === 0) return map;
    fieldMaps.set(fieldMapKey(listKey), map);
    const first = Array.isArray(fields) ? (fields[0] as { list_id?: unknown } | null | undefined) : undefined;
    if (first && typeof first.list_id === 'number') {
        fieldMaps.set(fieldMapKey(String(first.list_id)), map);
        mapListIds.set(map, first.list_id);
    }
    return map;
}

export function buildFieldMap(fields: unknown): FieldKeyMap {
    const toSlug: Record<string, string> = {};
    const toFid: Record<string, string> = {};
    if (Array.isArray(fields)) {
        for (const f of fields as Array<{ id?: number; slug?: string } | null>) {
            // Guard de entrada malformada (v0.1.114): una entrada nula rompía
            // el mapa entero → la lista quedaba sin traducción de claves y la
            // tabla se veía vacía. Mejor saltear la fila mala.
            if (f && typeof f.id === 'number' && typeof f.slug === 'string') {
                toSlug[`f${f.id}`] = f.slug;
                toFid[f.slug] = `f${f.id}`;
            }
        }
    }
    return { toSlug, toFid };
}

/**
 * Carga el mapa de campos de una lista desde datos ya en mano (el bundle de la
 * ficha): así el primer listado de esa lista no tiene que pedir `/fields`
 * otra vez sólo para traducir las claves `f{id}`.
 */
export function primeFieldMap(listKeys: Array<string | number>, fields: unknown): FieldKeyMap {
    const map = buildFieldMap(fields);
    // La MISMA clave que leen `ensureFieldMap` y `rememberFieldKey` (con la
    // empresa): sin el prefijo el mapa quedaba guardado donde nadie lo busca
    // —el listado volvía a pedir `/fields`— y sin separar por empresa.
    for (const k of listKeys) {
        fieldMaps.set(fieldMapKey(String(k)), map);
        if (typeof k === 'number') mapListIds.set(map, k);
    }
    return map;
}

/**
 * v0.1.300 — Suma un campo recién creado al mapa de su lista sin esperar a que
 * vuelva `/fields`: los registros se refrescan a la vez que los campos y, si
 * llegaban primero, la clave `f{id}` nueva quedaba sin traducir (la columna
 * del ID automático o de un calculado salía en "—" hasta recargar).
 */
export function rememberFieldKey(field: { id: number; slug: string; list_id?: number }, listKey?: string | number): void {
    const maps = new Set<FieldKeyMap>();
    for (const key of [field.list_id, listKey]) {
        const map = key !== undefined ? fieldMaps.get(fieldMapKey(String(key))) : undefined;
        if (map) maps.add(map);
    }
    // Todos los mapas de la lista, no sólo el de la clave pedida: si la tabla
    // traduce con el del slug y el campo se creó desde el editor (que pidió los
    // campos por id), la columna nueva quedaba en "—" hasta recargar.
    if (field.list_id !== undefined) {
        for (const map of fieldMaps.values()) if (mapListIds.get(map) === field.list_id) maps.add(map);
    }
    for (const map of maps) {
        map.toSlug[`f${field.id}`] = field.slug;
        map.toFid[field.slug] = `f${field.id}`;
    }
}

/** Devuelve el mapa de campos de una lista (cache → fetch on-demand). */
async function ensureFieldMap(listKey: string): Promise<FieldKeyMap> {
    const cached = fieldMaps.get(fieldMapKey(listKey));
    if (cached) return cached;
    try {
        const boot = getBootData();
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (boot.tenantId !== null) headers['X-Tenant-Id'] = String(boot.tenantId);
        const res = await appFetch(`${boot.restRoot.replace(/\/$/, '')}/lists/${listKey}/fields`, {
            headers,
            credentials: 'include',
        });
        const payload = res.ok ? await readJson(res) : null;
        return storeFieldMap(listKey, (payload as { data?: unknown } | null)?.data);
    } catch {
        return { toSlug: {}, toFid: {} };
    }
}

/** RecordDto backend (`data` con claves f{id}) → RecordEntity UI (`fields` por slug). */
export function mapRecord(raw: unknown, map: FieldKeyMap): unknown {
    if (!raw || typeof raw !== 'object') return raw;
    const r = raw as Record<string, unknown>;
    const source = (r.data as Record<string, unknown> | undefined) ?? {};
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(source)) {
        fields[map.toSlug[k] ?? k] = v; // f{id} → slug (fallback: deja la clave)
    }
    // Las relations vienen keyed por f{id} igual que data → traducimos a slug
    // (la UI del fork las lee por `record.relations[field.slug]`).
    const relSource = (r.relations as Record<string, unknown> | undefined) ?? {};
    const relations: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(relSource)) {
        relations[map.toSlug[k] ?? k] = v;
    }
    // Fórmulas (A1): el motivo de las que dieron error, por slug; el valor
    // pasa a ser «#ERROR» con el motivo (ver `FormulaErrorValue`).
    const errSource = (r.formula_errors as Record<string, unknown> | undefined) ?? {};
    let formulaErrors: Record<string, string> | undefined;
    for (const [k, v] of Object.entries(errSource)) {
        if (typeof v !== 'string') continue;
        const slug = map.toSlug[k] ?? k;
        (formulaErrors ??= {})[slug] = v;
        fields[slug] = new FormulaErrorValue(v);
    }
    return {
        id: r.id,
        fields,
        relations,
        ...(formulaErrors ? { formula_errors: formulaErrors } : {}),
        // Subtareas (v0.1.132): la jerarquía es por ID, no por slug — pasa tal cual.
        parent_id: (r.parent_id as number | null | undefined) ?? null,
        subtask_count: (r.subtask_count as number | undefined) ?? 0,
        // v0.1.133 — el listado sólo dice SI hay descripción (el documento se
        // pide aparte al abrir la ficha).
        has_description: r.has_description === true,
        // A8 — bloqueantes abiertos (icono «bloqueado») y lo reprogramado en cadena.
        ...(typeof r.blocked_by_open === 'number' ? { blocked_by_open: r.blocked_by_open } : {}),
        // C5 — solicitudes de aprobación pendientes (indicador de la fila).
        ...(typeof r.approval_pending === 'number' && r.approval_pending > 0 ? { approval_pending: r.approval_pending } : {}),
        ...(Array.isArray(r.rescheduled) ? { rescheduled: r.rescheduled } : {}),
        // A9 — progreso de los checklists (sólo si el registro tiene ítems).
        ...(isChecklistProgress(r.checklist) ? { checklist: { done: r.checklist.done, total: r.checklist.total } } : {}),
        // v0.1.511 (A18b) — desde cuándo está en su estado (ISO UTC con 'Z').
        ...(typeof r.status_since === 'string' ? { status_since: r.status_since } : {}),
        created_by: r.created_by,
        // El fork asume timestamps naive-UTC (les concatena 'Z' al formatear,
        // herencia del plugin WP). El backend nuevo devuelve ISO con 'Z' → la
        // quitamos para no producir '...ZZ' (Invalid Date).
        created_at: stripZ(r.created_at),
        updated_at: stripZ(r.updated_at),
    };
}

function isChecklistProgress(v: unknown): v is { done: number; total: number } {
    return typeof v === 'object' && v !== null && typeof (v as { done?: unknown }).done === 'number' && typeof (v as { total?: unknown }).total === 'number';
}

/**
 * Fórmulas (A1) — en un bundle (registros anidados en grupos/celdas) cada
 * registro trae `formula_errors` por slug: el valor pasa a `FormulaErrorValue`
 * (ver `mapRecord`). Muta el payload recién llegado (no se comparte).
 */
export function wrapFormulaErrorsDeep(value: unknown, depth: number): void {
    if (depth > 8 || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (const v of value) wrapFormulaErrorsDeep(v, depth + 1);
        return;
    }
    const obj = value as Record<string, unknown>;
    const errors = obj.formula_errors;
    const fields = obj.fields;
    if (errors && typeof errors === 'object' && fields && typeof fields === 'object') {
        for (const [slug, msg] of Object.entries(errors as Record<string, unknown>)) {
            if (typeof msg === 'string') (fields as Record<string, unknown>)[slug] = new FormulaErrorValue(msg);
        }
        return;
    }
    for (const v of Object.values(obj)) wrapFormulaErrorsDeep(v, depth + 1);
}

function stripZ(value: unknown): unknown {
    return typeof value === 'string' ? value.replace(/Z$/, '') : value;
}

/** Body de create/update: `{fields:{slug:v}}` UI → `{data:{f{id}:v}}` backend. */
export function mapRecordBody(body: unknown, map: FieldKeyMap): unknown {
    if (!body || typeof body !== 'object') return body;
    const b = body as Record<string, unknown>;
    const src = (b.fields as Record<string, unknown> | undefined) ?? (b.data as Record<string, unknown> | undefined);
    if (!src) return body;
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
        data[map.toFid[k] ?? k] = v; // slug → f{id} (fallback: deja la clave)
    }
    return b.parent_id !== undefined ? { data, parent_id: b.parent_id } : { data };
}

/**
 * Normaliza la respuesta del backend NestJS al `{ data, meta }` que espera la
 * UI: envelope inconsistente, records con claves f{id}→slug y paginación
 * cursor→página.
 */
async function normalizeCloudResponse<T>(
    path: string,
    payload: unknown,
    method: Method = 'GET',
): Promise<ApiResponse<T>> {
    // v0.1.135 — el path de CREAR un record es el mismo que el del listado
    // (`POST /lists/:l/records`), pero la respuesta es UN registro. Sin mirar
    // el método, el creado se normalizaba como si fuera una página vacía y el
    // caller recibía `[]` — así se perdía el id del registro recién creado.
    const kind = method === 'POST' && recordsPathKind(path) === 'list'
        ? 'item'
        : recordsPathKind(path);

    if (kind !== null) {
        const listKey = listKeyFromPath(path) ?? '';
        const map = await ensureFieldMap(listKey);
        if (kind === 'item') {
            return { data: mapRecord(payload, map) as T };
        }
        const env = (payload ?? {}) as { data?: unknown; meta?: Record<string, unknown> };
        const rows = Array.isArray(env.data) ? env.data.map((r) => mapRecord(r, map)) : [];
        // v0.1.187 — con `page` el backend devuelve el total real y la UI
        // pagina de verdad; sin `page` la tanda se sirve como una sola página.
        return { data: rows as T, meta: cloudRecordsMeta(env.meta, rows.length) };
    }

    // C6 — alta desde una plantilla: `{ data: registro, meta }` con el registro
    // en claves f{id} (como el alta de siempre).
    if (method === 'POST' && FROM_TEMPLATE_RE.test(path)) {
        const map = await ensureFieldMap(listKeyFromPath(path) ?? '');
        const env = (payload ?? {}) as { data?: unknown; meta?: Record<string, unknown> };
        return { data: mapRecord(env.data, map) as T, meta: env.meta };
    }

    // Bundles de la vista agrupada y del kanban (los registros ya vienen por
    // slug desde el servidor): las fórmulas con error pasan a «#ERROR».
    if (/\/records\/(grouped|kanban)-bundle$/.test(path)) {
        wrapFormulaErrorsDeep(payload, 0);
    }

    // Widget data de dashboards: el payload ES la WidgetData y puede tener un
    // `data` propio (charts: `{data:[…]}`). NO lo desenvolvemos (si no, el chart
    // pierde su `.data`); lo devolvemos tal cual bajo `res.data`.
    if (/\/widgets\/[^/]+\/data$/.test(path)) {
        return { data: payload as T };
    }

    // Bundle de widgets (PERF-03): `{ [widgetId]: WidgetData }`. Igual que el
    // single-widget, se devuelve tal cual (cada WidgetData chart tiene su `.data`).
    // v0.1.286 — la vista previa de un widget sin guardar, igual.
    if (/\/widgets\/(data|preview)$/.test(path)) {
        return { data: payload as T };
    }

    // v0.1.464 (J1) — el informe calculado: `{ data: {bloque: datos}, period,
    // compare }`. Desenvolverlo perdería el período y la comparación.
    if (/^\/reports\/(\d+\/bundle|preview)$/.test(path)) {
        return { data: payload as T };
    }

    // Endpoint de fields: cacheamos el mapa de la lista (lo usan los records).
    if (/\/lists\/[^/]+\/fields$/.test(path)) {
        const listKey = listKeyFromPath(path);
        const arr = (payload as { data?: unknown } | null)?.data;
        if (listKey) storeFieldMap(listKey, arr);
    }

    // Genérico: enveloped (`{data}`) → desenvolver; objeto crudo → envolver.
    if (payload && typeof payload === 'object' && 'data' in (payload as object)) {
        const env = payload as { data?: unknown; meta?: Record<string, unknown> };
        return { data: normalizeDates(env.data) as T, meta: env.meta };
    }
    return { data: normalizeDates(payload) as T };
}

/**
 * Quita la `Z` de los timestamps `*_at` (naive-UTC, como el plugin) en objetos
 * de nivel superior o arrays de objetos (listas, fields, views…). El fork les
 * concatena 'Z' al formatear; sin esto verían '...ZZ' → Invalid Date.
 */
export function normalizeDates(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalizeDates);
    if (value && typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        const out: Record<string, unknown> = { ...obj };
        for (const [k, v] of Object.entries(obj)) {
            if (/_at$/.test(k) && typeof v === 'string') out[k] = v.replace(/Z$/, '');
        }
        return out;
    }
    return value;
}

/**
 * Módulos aún no cableados al backend NestJS: en vez de dejar que la UI dispare
 * requests que devuelven 404/400 (ruido en consola y secciones que parecen
 * rotas), devolvemos un vacío seguro. Cada stub se apaga solo al poner el
 * módulo en `true` en CLOUD_WIRED (cuando se conecta de verdad).
 */
function cloudStub(method: Method, path: string): { data: unknown } | null {
    if (method !== 'GET') return null;
    // Ojo: algunos hooks embeben el query string en el path (…/aggregates?fields=…),
    // así que matcheamos permitiendo un `?` o fin de string.
    if (!CLOUD_WIRED.aggregates && /\/records\/aggregates(\?|$)/.test(path)) return { data: { totals: {} } };
    if (!CLOUD_WIRED.recurrences && /\/recurrences(\?|$)/.test(path)) return { data: [] };
    if (!CLOUD_WIRED.dashboards && /^\/dashboards(\/|\?|$)/.test(path)) return { data: [] };
    if (!CLOUD_WIRED.automations && /^\/(triggers|actions)(\?|$)/.test(path)) return { data: [] };
    return null;
}

async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<ApiResponse<T>> {
    const boot = getBootData();
    const stub = cloudStub(method, path);
    if (stub) return { data: stub.data as T };
    // El listado de records pagina por CURSOR con `limit` (máx 200), pero la
    // UI del fork manda `per_page`/`page`. Traducimos `per_page → limit`
    // (capado a 200) para que Kanban/Tarjetas/Calendario —que piden
    // per_page=500— traigan más de los 50 por defecto.
    const query =
        method === 'GET' && recordsPathKind(path) === 'list'
            ? cloudRecordsQuery(opts.query)
            : opts.query;
    const url = buildUrl(path, query);

    const headers: Record<string, string> = {
        Accept: 'application/json',
        // v0.1.461 — qué pestaña hizo el pedido: el realtime ignora SÓLO su eco.
        ...rtOriginHeaders(),
    };
    // Auth: cookie de sesión httpOnly + workspace activo por header.
    if (boot.tenantId !== null) headers['X-Tenant-Id'] = String(boot.tenantId);

    let body: BodyInit | undefined;
    if (opts.body !== undefined && method !== 'GET') {
        headers['Content-Type'] = opts.contentType ?? 'application/json';
        let payload: unknown = opts.body;
        if (recordsPathKind(path) !== null) {
            const map = await ensureFieldMap(listKeyFromPath(path) ?? '');
            payload = mapRecordBody(opts.body, map);
        } else if (FROM_TEMPLATE_RE.test(path)) {
            // C6 — alta desde una plantilla: `fields` por slug → `data` por f{id},
            // conservando `template_id` y `parent_id`.
            const map = await ensureFieldMap(listKeyFromPath(path) ?? '');
            const { fields: _f, data: _d, ...rest } = opts.body as Record<string, unknown>;
            const mapped = mapRecordBody(opts.body, map) as { data?: Record<string, unknown> };
            payload = { ...rest, data: mapped.data ?? {} };
        }
        body = JSON.stringify(payload);
    }

    const response = await appFetch(url, {
        method,
        headers,
        body,
        credentials: 'include',
        signal: opts.signal,
    });

    const contentType = response.headers.get('Content-Type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson ? ((await readJson(response)) as object | null) : null;

    if (!response.ok) {
        const message = failureText(response.status, payload);
        const code =
            (payload && typeof payload === 'object' && 'code' in payload && String(payload.code)) ||
            'imcrm_http_error';
        const errors =
            (payload && typeof payload === 'object' && 'data' in payload &&
                typeof (payload as Record<string, unknown>).data === 'object' &&
                ((payload as { data?: { errors?: Record<string, string> } }).data?.errors ?? {})) ||
            {};
        throw new ApiError(message, response.status, code, errors);
    }

    const slugRenamed = parseSlugRename(response.headers.get('X-Imagina-CRM-Slug-Renamed'));

    const normalized = await normalizeCloudResponse<T>(path, payload, method);
    return { ...normalized, slugRenamed };
}

export const api = {
    get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
    post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
        request<T>('POST', path, { ...opts, body }),
    patch: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
        request<T>('PATCH', path, { ...opts, body }),
    put: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
        request<T>('PUT', path, { ...opts, body }),
    delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};
