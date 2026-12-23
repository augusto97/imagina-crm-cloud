import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AutomationDispatcher } from '../automations/automation-dispatcher.service';
import {
    APPROVAL_FIELD_OPTIONS,
    analyzeUserPattern,
    autonumberSettings,
    defaultKindsFor,
    fieldDefaultOf,
    fieldShowIfOf,
    fieldValidationOf,
    showIfCycle,
    showIfOpNeedsValue,
    showIfSourceOps,
    isUserWritableType,
    currencyFieldDefaults,
    fieldConversionError,
    suggestAutonumberPrefix,
    validationKindsFor,
    JS_RESERVED_SLUGS,
    safeNewFieldSlug,
    AI_INPUT_TYPES,
    evaluateComputed,
    formatEmailFieldValue,
    formulaDependencies,
    formulaDisplayConfig,
    formulaHealth,
    formulaResultTypeOf,
    formulaToDisplay,
    inferFormulaResultType,
    prepareFormula,
    isDataField,
    isMirrorField,
    mirrorFieldKey,
    mirrorFromPlace,
    mirrorSourceName,
    isThroughField,
    jsonbKeyForField,
    LOOKUP_TARGET_TYPES,
    managedFieldLockMap,
    parseFieldConfig,
    readApprovalFlowId,
    resolveTitleFieldId,
    ROLLUP_MINMAX_TYPES,
    ROLLUP_NUMERIC_TYPES,
    readMirrorListMarker,
    slugify,
    storeEditableSlugs,
    validateFieldValue,
    type CreateFieldInput,
    type Field,
    type FieldShowIfCondition,
    type FieldConvertPreview,
    type FieldConvertPreviewRequest,
    type FieldType,
    type ManagedFieldLock,
    type MirrorListMarker,
    type UpdateFieldInput
} from '@imagina-base/shared';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { approvalFlows, lists, records } from '../db/schema';
import { assignmentKeys, type AclSubject, effectivePermissions, guestExtraHidden, listRowInScope, renameHiddenFieldSlug, scopeWhere, withDependentComputed } from '../lists/list-acl';
import type { Tx } from '../db/client';
import { pgErrorCode } from '../common/http-exception.filter';
import { RealtimeService } from '../realtime/realtime.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { ListsService } from '../lists/lists.service';
import { ThroughEngine, type ThroughPlan } from '../records/through-fields';
import { withComputedExprs } from '../records/computed-sql';
import { applyRowFormulas, buildFormulaRuntime } from '../records/formula-runtime';
import type { FilterableField } from '../records/query-builder';
import { FieldsRepository, type FieldRow } from './fields.repository';
import {
    CONVERT_BATCH,
    ConversionTally,
    convertFieldValue,
    loadConversionContext,
    migrateFieldData,
    previewFieldData,
    withConversionOptions,
    type ConversionContext,
} from './field-conversion';
import { readTenantFormat } from '../tenancy/tenant-format';
import { trashRow } from '../trash/trash-ops';
import { assertButtonConfigRefs } from '../buttons/button-config-refs';

/** Un camino posible para un lookup/rollup de una lista (v0.1.170). El shape vive en shared. */
export type { RelationPath } from '@imagina-base/shared';
import type { RelationPath } from '@imagina-base/shared';

@Injectable()
export class FieldsService {
    /** Motor de lookup/rollup (v0.1.170): plain class, sin DI, así los specs
     *  que instancian este service a mano no cambian. */
    readonly through = new ThroughEngine(this);

    constructor(
        private readonly tenantDb: TenantDb,
        private readonly repo: FieldsRepository,
        private readonly lists: ListsService,
        private readonly realtime: RealtimeService,
        // v0.1.392 — el dispatcher recuerda qué campos esperan las automatizaciones
        // de la lista: un campo nuevo o borrado lo recalcula.
        @Optional() private readonly automationTriggers?: AutomationDispatcher,
    ) {}

    /** Los campos de la lista cambiaron: las pestañas y el caché de disparadores. */
    private fieldsChanged(tenantId: number, listId: number): void {
        this.realtime.fields(tenantId, listId);
        void this.automationTriggers?.invalidate(tenantId, listId);
    }

    /** Campo por id en cualquier lista del tenant (para resolver relaciones cruzadas). */
    async findAnyByIdWithinTx(tx: Tx, tenantId: number, fieldId: number): Promise<Field | null> {
        const row = await this.repo.findAnyById(tx, tenantId, fieldId);
        return row ? toField(row) : null;
    }

    /** Varios campos por id en UNA consulta (los planes de lookup/rollup). */
    async findAnyByIdsWithinTx(tx: Tx, tenantId: number, fieldIds: number[]): Promise<Field[]> {
        return (await this.repo.findAnyByIds(tx, tenantId, fieldIds)).map(toField);
    }

    /** Los campos de varias listas en UNA consulta, por lista. */
    async listByListIdsWithinTx(tx: Tx, tenantId: number, listIds: number[]): Promise<Map<number, Field[]>> {
        const out = new Map<number, Field[]>(listIds.map((id) => [id, []]));
        for (const row of await this.repo.listByLists(tx, tenantId, listIds)) out.get(row.listId)?.push(toField(row));
        return out;
    }

    /**
     * Planes de los lookup/rollup de una lista (v0.1.170). Camino rápido sin
     * transacción cuando la lista no tiene ninguno — el caso del 99% de las
     * listas no paga nada.
     */
    async throughPlansFor(tenantId: number, listId: number, fields: Field[]): Promise<ThroughPlan[]> {
        if (!ThroughEngine.hasThrough(fields)) return [];
        return this.tenantDb.withTenant(tenantId, (tx) => this.through.plans(tx, tenantId, listId, fields));
    }

    /**
     * Slugs de TODO lo que quien pide no ve en esta lista: lo oculto para su
     * acceso, lo que un invitado nunca ve, las búsquedas/resúmenes hacia
     * listas que no alcanza (SEC-36) y los derivados (calculado, fórmula,
     * campo con IA) que dependen de cualquiera de ellos. Es la MISMA regla del
     * listado de registros; quien compare sólo contra `fields_hidden` deja
     * pasar un derivado de un campo oculto.
     */
    async hiddenSlugsFor(
        tenantId: number,
        list: { id: number; settings: Record<string, unknown> },
        fields: Field[],
        actor: AclSubject,
    ): Promise<Set<string>> {
        if (actor.role === 'admin') return new Set();
        const slugs = effectivePermissions(list.settings, actor).fields_hidden;
        const ids = new Set<number>([
            ...fields.filter((f) => slugs.includes(f.slug)).map((f) => f.id),
            ...guestExtraHidden(fields, actor),
        ]);
        const plans = await this.throughPlansFor(tenantId, list.id, fields);
        if (plans.length > 0) {
            const restricted = await this.tenantDb.withTenant(tenantId, (tx) => this.through.restrictedFor(tx, tenantId, plans, actor));
            for (const id of restricted) ids.add(id);
        }
        const all = withDependentComputed(fields, ids);
        return new Set(fields.filter((f) => all.has(f.id)).map((f) => f.slug));
    }

    /**
     * v0.1.525 — El título de registros de varias listas TAL COMO LO VE quien
     * pregunta: «Registro #12» si ese registro no está a su alcance, si no ve
     * el campo del título o si está vacío. Para los paneles que juntan
     * registros de toda la empresa (cobros y suscripciones de una conexión).
     */
    async titleReaderFor(
        tenantId: number,
        actor: AclSubject,
        lists: ReadonlyArray<{ id: number; settings: Record<string, unknown> }>,
    ): Promise<(listId: number, row: { id: number; createdBy: number; data: unknown }) => string> {
        const byId = new Map(lists.map((l) => [l.id, l]));
        const keys = new Map<number, string | null>();
        for (const list of byId.values()) {
            const fields = await this.listByListId(tenantId, list.id);
            const hidden = await this.hiddenSlugsFor(tenantId, list, fields, actor);
            const titleId = resolveTitleFieldId(fields.filter((f) => !hidden.has(f.slug)), list.settings);
            keys.set(list.id, titleId !== null ? jsonbKeyForField(titleId) : null);
        }
        return (listId, row) => {
            const list = byId.get(listId);
            const key = keys.get(listId);
            const plain = `Registro #${row.id}`;
            if (!list || !key || !listRowInScope(list.settings, actor, 'view', row)) return plain;
            const v = ((row.data ?? {}) as Record<string, unknown>)[key];
            return typeof v === 'string' && v.trim() !== '' ? v : plain;
        };
    }

    /**
     * Caminos disponibles para un lookup/rollup de la lista: sus propias
     * relaciones (hacia afuera) y las relaciones de otras listas que apuntan
     * a ella (hacia adentro). Es lo que ofrece el editor de config.
     */
    async relationPaths(tenantId: number, listIdOrSlug: string): Promise<RelationPath[]> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const [rows, lists] = await Promise.all([
            this.tenantDb.withTenant(tenantId, (tx) => this.repo.relationFieldsTouching(tx, tenantId, list.id)),
            this.lists.list(tenantId),
        ]);
        const names = new Map(lists.map((l) => [l.id, l.name]));
        const out: RelationPath[] = [];
        for (const r of rows) {
            const targetListId = Number((r.config as { target_list_id?: unknown }).target_list_id ?? 0);
            if (!Number.isInteger(targetListId) || targetListId <= 0) continue;
            const direction = r.listId === list.id ? 'forward' : 'reverse';
            const otherListId = direction === 'forward' ? targetListId : r.listId;
            out.push({
                relation_field_id: r.id,
                relation_label: r.label,
                direction,
                list_id: r.listId,
                list_name: names.get(r.listId) ?? `#${r.listId}`,
                other_list_id: otherListId,
                other_list_name: names.get(otherListId) ?? `#${otherListId}`,
            });
        }
        return out;
    }

    /**
     * Valida la config de un lookup/rollup contra el estado real (v0.1.170):
     * la relación existe, es `relation` y toca esta lista; el campo destino
     * es de la lista del otro lado y de un tipo compatible con la operación.
     * Sólo se valida lo PRESENTE: una config a medias (sin relación todavía)
     * se acepta y el campo sale vacío — igual que un relation sin destino.
     */
    private async assertThroughConfig(
        tx: Tx,
        tenantId: number,
        listId: number,
        type: FieldType,
        config: Record<string, unknown>,
    ): Promise<void> {
        if (type === 'ai') {
            // v0.1.277 — las fuentes de un campo con IA: de ESTA lista y legibles.
            for (const id of (config.inputs as unknown[] | undefined) ?? []) {
                const f = await this.repo.findAnyById(tx, tenantId, Number(id));
                if (!f || f.listId !== listId) {
                    throw new BadRequestException({ code: 'invalid_field_config', message: 'Una de las fuentes no es un campo de esta lista', data: { status: 400, errors: { inputs: 'Inválido' } } });
                }
                if (!AI_INPUT_TYPES.includes(f.type)) {
                    throw new BadRequestException({ code: 'invalid_field_config', message: `«${f.label}» no se puede usar como fuente de la IA`, data: { status: 400, errors: { inputs: 'Inválido' } } });
                }
            }
            return;
        }
        if (!isThroughField(type)) return;
        const fail = (field: string, message: string): never => {
            throw new BadRequestException({
                code: 'invalid_field_config',
                message,
                data: { status: 400, errors: { [field]: message } },
            });
        };
        const relId = Number(config.relation_field_id ?? 0);
        if (!(Number.isInteger(relId) && relId > 0)) return;
        const rel = await this.repo.findAnyById(tx, tenantId, relId);
        if (!rel || rel.type !== 'relation') {
            return fail('relation_field_id', 'La relación elegida no existe o no es un campo de tipo relación');
        }
        const targetListId = Number((rel.config as { target_list_id?: unknown }).target_list_id ?? 0);
        let otherListId: number;
        if (rel.listId === listId && targetListId > 0) otherListId = targetListId;
        else if (targetListId === listId) otherListId = rel.listId;
        else return fail('relation_field_id', 'La relación elegida no conecta con esta lista');

        const targetId = Number(config.target_field_id ?? 0);
        const operation = typeof config.operation === 'string' ? config.operation : '';
        if (type === 'rollup' && operation === 'count') return;
        if (!(Number.isInteger(targetId) && targetId > 0)) return;
        const target = await this.repo.findAnyById(tx, tenantId, targetId);
        if (!target || target.listId !== otherListId) {
            return fail('target_field_id', 'El campo elegido no pertenece a la lista del otro lado de la relación');
        }
        const tType = target.type as FieldType;
        if (type === 'lookup' && !LOOKUP_TARGET_TYPES.includes(tType)) {
            return fail('target_field_id', `Un lookup no puede traer un campo de tipo '${tType}'`);
        }
        if (type === 'rollup') {
            if ((operation === 'sum' || operation === 'avg') && !ROLLUP_NUMERIC_TYPES.includes(tType)) {
                return fail('target_field_id', 'Sumar o promediar requiere un campo numérico');
            }
            if ((operation === 'min' || operation === 'max') && !ROLLUP_MINMAX_TYPES.includes(tType)) {
                return fail('target_field_id', 'Mínimo y máximo requieren un campo numérico o de fecha');
            }
        }
    }

    /**
     * Fórmulas (A1) — la fórmula llega como la escribió la persona (por NOMBRE,
     * o mezclando `{#id}`) y se GUARDA por id. Se revisa entera: sintaxis
     * (con la columna del error), campos que existen y se pueden usar, que no
     * se use a sí misma y que no forme un ciclo con otras fórmulas. También
     * recuerda el nombre de cada campo usado (`labels`): si uno va a la
     * papelera, el error lo nombra. Una fórmula vacía se acepta (el campo
     * sale vacío, como un lookup a medio configurar).
     */
    private async normalizeFormula(
        tx: Tx,
        tenantId: number,
        listId: number,
        selfId: number | null,
        config: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        const text = typeof config.formula === 'string' ? config.formula : '';
        if (text.trim() === '') {
            const out: Record<string, unknown> = { ...config, formula: '' };
            delete out.labels;
            return out;
        }
        const fields = (await this.repo.listByList(tx, tenantId, listId)).map(toField);
        const res = prepareFormula(text, fields, selfId);
        if (!res.ok) {
            throw new BadRequestException({
                code: 'invalid_formula',
                message: res.error.message,
                data: {
                    status: 400,
                    errors: { formula: res.error.message },
                    formula_error: { start: res.error.start, end: res.error.end },
                },
            });
        }
        return { ...config, formula: res.stored, labels: res.labels };
    }

    /**
     * Fórmulas (A1) — lo que la interfaz necesita de cada fórmula de la lista
     * (texto por nombre, tipo de resultado, si compila a SQL y por qué no, si
     * algún campo que usa ya no existe). Derivado en cada lectura.
     */
    private formulaInfos(fields: Field[], plans: ThroughPlan[], tenantId: number): Map<number, NonNullable<Field['formula']>> {
        const out = new Map<number, NonNullable<Field['formula']>>();
        const formulas = fields.filter((f) => f.type === 'formula');
        if (formulas.length === 0) return out;
        const byId = new Map(fields.map((f) => [f.id, f]));
        const targets = new Map(plans.map((p) => [p.field.id, p.targetField]));
        const throughTarget = (id: number) => {
            const t = targets.get(id);
            return t ? { type: t.type, config: t.config } : null;
        };
        const available = withComputedExprs(
            new Map<number, FilterableField>([
                ...fields.map((f): [number, FilterableField] => [f.id, { id: f.id, type: f.type }]),
                ...this.through.filterableFor(plans, tenantId),
            ]),
            fields,
        );
        for (const f of formulas) {
            const cfg = (f.config ?? {}) as Record<string, unknown>;
            const stored = typeof cfg.formula === 'string' ? cfg.formula : '';
            const labels = (cfg.labels && typeof cfg.labels === 'object' ? cfg.labels : {}) as Record<string, string>;
            const ff = available.get(f.id);
            const display = formulaDisplayConfig(f, { fields: byId, throughTarget });
            out.set(f.id, {
                display: formulaToDisplay(stored, fields, labels),
                result_type: formulaResultTypeOf(f, { fields: byId, throughTarget }),
                inferred_type: inferFormulaResultType(stored, { fields: byId, throughTarget }).type,
                display_config: display.config,
                sql: ff?.expr !== undefined,
                sql_reason: ff?.expr !== undefined ? null : (ff?.formulaReason ?? 'la fórmula no se puede llevar a la base'),
                error: formulaHealth(f, fields),
                dependencies: formulaDependencies(cfg),
            });
        }
        return out;
    }

    /**
     * v0.1.300 — Valida y normaliza las reglas comunes de la config
     * (`default_value`, `validation`) contra el campo y su lista:
     *  - el valor por defecto tiene que ser de un tipo que el campo admite y,
     *    si es fijo, un valor válido (se guarda ya normalizado);
     *  - una expresión regular propia pasa el análisis anti-ReDoS
     *    (`analyzeUserPattern`) — un patrón peligroso nunca se guarda;
     *  - mínimo/máximo del tipo correcto y en orden;
     *  - "obligatorio si" apunta a OTRO campo de la misma lista.
     * Lo que no aplica al tipo se descarta (cambiar el tipo no deja reglas
     * huérfanas).
     */
    private async normalizeRules(
        tx: Tx,
        tenantId: number,
        listId: number,
        selfId: number | null,
        type: FieldType,
        config: Record<string, unknown>,
        /** A7 — la config que tenía el campo (para conservar reglas de un campo que está en la papelera). */
        previous: Record<string, unknown> | null = null,
    ): Promise<Record<string, unknown>> {
        if (!isUserWritableType(type)) return config;
        const fail = (key: string, message: string): never => {
            throw new BadRequestException({
                code: 'invalid_field_config',
                message,
                data: { status: 400, errors: { [key]: message } },
            });
        };
        const out: Record<string, unknown> = { ...config };
        const base = { ...config };
        delete base.validation;
        delete base.default_value;

        const def = fieldDefaultOf(config);
        if (def) {
            if (!defaultKindsFor(type).includes(def.kind)) {
                delete out.default_value;
            } else if (def.kind === 'value') {
                const res = validateFieldValue({ type, config: base, is_required: false }, def.value);
                if (!res.ok) return fail('default_value', `El valor por defecto no es válido: ${res.error}`);
                if (res.value === null) delete out.default_value;
                else out.default_value = { kind: 'value', value: res.value };
            } else {
                out.default_value = { kind: def.kind };
            }
        } else if (config.default_value === null) {
            delete out.default_value;
        }

        const v = fieldValidationOf(config);
        if (v) {
            const kinds = validationKindsFor(type);
            const rule: Record<string, unknown> = {};
            const msg = (k: 'range_message' | 'length_message' | 'format_message'): void => {
                if (typeof v[k] === 'string' && v[k]!.trim() !== '') rule[k] = v[k]!.trim();
            };
            if (kinds.range !== null) {
                const want = kinds.range === 'number' ? 'number' : 'string';
                for (const k of ['min', 'max'] as const) {
                    const val = v[k];
                    if (val === null || val === undefined) continue;
                    if (typeof val !== want) fail(`validation.${k}`, kinds.range === 'number' ? 'El mínimo y el máximo tienen que ser números.' : 'El mínimo y el máximo tienen que ser fechas.');
                    rule[k] = val;
                }
                if (rule.min !== undefined && rule.max !== undefined && (rule.min as number | string) > (rule.max as number | string)) {
                    fail('validation.min', 'El mínimo no puede ser mayor que el máximo.');
                }
                msg('range_message');
            }
            if (kinds.length) {
                if (typeof v.min_length === 'number') rule.min_length = v.min_length;
                if (typeof v.max_length === 'number') rule.max_length = v.max_length;
                if (typeof rule.min_length === 'number' && typeof rule.max_length === 'number' && rule.min_length > rule.max_length) {
                    fail('validation.min_length', 'El largo mínimo no puede ser mayor que el máximo.');
                }
                msg('length_message');
            }
            if (kinds.format && v.format) {
                rule.format = v.format;
                if (v.format === 'regex') {
                    const pattern = typeof v.pattern === 'string' ? v.pattern : '';
                    const check = analyzeUserPattern(pattern);
                    if (!check.ok) fail('validation.pattern', check.reason);
                    rule.pattern = pattern;
                    if (v.pattern_ignore_case === true) rule.pattern_ignore_case = true;
                }
                msg('format_message');
            }
            const ri = v.required_if;
            if (kinds.requiredIf && ri && ri.field_id !== null && ri.field_id !== undefined) {
                if (ri.field_id === selfId) fail('validation.required_if', 'Un campo no puede depender de sí mismo.');
                const other = await this.repo.findById(tx, tenantId, listId, ri.field_id);
                if (!other) fail('validation.required_if', 'El campo de la condición no es de esta lista.');
                rule.required_if = {
                    field_id: ri.field_id,
                    op: ri.op,
                    ...(ri.op !== 'not_empty' && ri.value !== undefined ? { value: ri.value } : {}),
                    ...(typeof ri.message === 'string' && ri.message.trim() !== '' ? { message: ri.message.trim() } : {}),
                };
            }
            if (Object.keys(rule).length > 0) out.validation = rule;
            else delete out.validation;
        } else if (config.validation === null) {
            delete out.validation;
        }

        // A7 — «Mostrar sólo si…».
        if (config.show_if === null || config.show_if === undefined) {
            delete out.show_if;
        } else {
            const showIf = await this.normalizeShowIf(tx, tenantId, listId, selfId, config, previous, fail);
            if (showIf) out.show_if = showIf;
            else delete out.show_if;
        }
        return out;
    }

    /**
     * A7 — Valida «Mostrar sólo si…»: cada regla apunta a OTRO campo de esta
     * lista que se pueda usar como condición, con un operador de su tipo y el
     * valor que ese operador pide; sin ciclos (A depende de B y B de A). Una
     * regla que ya estaba guardada y cuyo campo hoy está en la papelera se
     * CONSERVA (no aplica mientras tanto y vuelve a aplicar si se recupera);
     * una regla nueva hacia un campo que no está, se rechaza.
     */
    private async normalizeShowIf(
        tx: Tx,
        tenantId: number,
        listId: number,
        selfId: number | null,
        config: Record<string, unknown>,
        previous: Record<string, unknown> | null,
        fail: (key: string, message: string) => never,
    ): Promise<{ logic: 'and' | 'or'; conditions: FieldShowIfCondition[] } | null> {
        const raw = config.show_if as { conditions?: unknown } | null;
        if (raw && Array.isArray(raw.conditions) && raw.conditions.length > 10) {
            fail('show_if', 'Una condición puede tener hasta 10 reglas.');
        }
        const rule = fieldShowIfOf(config);
        if (!rule) return null;
        const fields = (await this.repo.listByList(tx, tenantId, listId)).map(toField);
        const byId = new Map(fields.map((f) => [f.id, f]));
        const kept = new Set((fieldShowIfOf(previous ?? {})?.conditions ?? []).map((c) => c.field_id));
        const conditions: FieldShowIfCondition[] = [];
        for (const c of rule.conditions) {
            const id = c.field_id as number;
            if (selfId !== null && id === selfId) fail('show_if', 'Un campo no puede depender de sí mismo.');
            const other = byId.get(id);
            if (!other) {
                // Ya estaba y su campo está en la papelera: se conserva tal cual.
                if (kept.has(id)) {
                    conditions.push(c);
                    continue;
                }
                return fail('show_if', 'El campo de la condición no es de esta lista.');
            }
            const ops = showIfSourceOps(other.type);
            if (ops.length === 0) fail('show_if', `«${other.label}» no se puede usar en una condición: se usan campos que se completan a mano.`);
            if (!ops.includes(c.op)) fail('show_if', `Esa regla no aplica a «${other.label}».`);
            if (!showIfOpNeedsValue(c.op)) {
                conditions.push({ field_id: id, op: c.op });
                continue;
            }
            conditions.push({ field_id: id, op: c.op, value: normalizeShowIfValue(other.type, c.op, c.value, other.label, fail) });
        }
        if (conditions.length === 0) return null;
        const next = { logic: rule.logic, conditions };
        if (selfId !== null) {
            const cycle = showIfCycle(fields, selfId, next);
            if (cycle) {
                const names = cycle.map((id) => `«${byId.get(id)?.label ?? id}»`).join(' → ');
                throw new BadRequestException({
                    code: 'show_if_cycle',
                    message: `Esa condición se cierra sobre sí misma (${names}): un campo no puede depender, directa o indirectamente, de uno que depende de él.`,
                    data: { status: 400, errors: { show_if: 'Condición circular' } },
                });
            }
        }
        return next;
    }

    async list(tenantId: number, listIdOrSlug: string): Promise<Field[]> {
        // Este es el listado que consume la UI: aquí sí se marca cuál es el
        // campo TÍTULO (v0.1.136), derivado de `settings.title_field_id` de la
        // lista con fallback al primer texto.
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const fields = await this.listByListId(tenantId, list.id);
        const titleId = resolveTitleFieldId(fields, list.settings);
        // v0.1.170 — los lookup/rollup viajan con su relación RESUELTA
        // (`through`): la UI formatea el valor con el campo del otro lado
        // (moneda, opciones con color, fecha) sin otra request. Derivado en
        // cada lectura, nunca persistido — no puede quedar viejo.
        let throughById = new Map<number, Field['through']>();
        let plans: ThroughPlan[] = [];
        if (ThroughEngine.hasThrough(fields)) {
            const [resolved, lists] = await Promise.all([
                this.throughPlansFor(tenantId, list.id, fields),
                this.lists.list(tenantId),
            ]);
            plans = resolved;
            const names = new Map(lists.map((l) => [l.id, l.name]));
            throughById = new Map(plans.map((p) => [p.field.id, ThroughEngine.info(p, names)]));
        }
        // Fórmulas (A1): el texto por nombre, el tipo de resultado y si filtra.
        const formulaById = this.formulaInfos(fields, plans, tenantId);
        return fields.map((f) => ({
            ...f,
            ...(f.id === titleId ? { is_primary: true } : {}),
            ...(isThroughField(f.type) ? { through: throughById.get(f.id) ?? null } : {}),
            ...(f.type === 'formula' ? { formula: formulaById.get(f.id) ?? null } : {}),
        }));
    }

    /**
     * Igual que `list()` pero con el `list_id` numérico YA resuelto: evita el
     * `lists.get` redundante cuando el caller (p.ej. RecordsService) ya resolvió
     * la lista. Ahorra una transacción con scope por request (perf).
     */
    async listByListId(tenantId: number, listId: number): Promise<Field[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.listByList(tx, tenantId, listId),
        );
        return rows.map(toField);
    }

    /**
     * Los campos de TODAS las listas de la empresa, agrupados por lista, en
     * una sola consulta (quien recorre muchas listas a la vez — «Mi trabajo» —
     * no hace una lectura por lista).
     */
    async listByTenantGrouped(tenantId: number): Promise<Map<number, Field[]>> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) => this.repo.listByTenant(tx, tenantId));
        const out = new Map<number, Field[]>();
        for (const row of rows) {
            const f = toField(row);
            const arr = out.get(f.list_id);
            if (arr) arr.push(f);
            else out.set(f.list_id, [f]);
        }
        return out;
    }

    /** Igual que listByListId pero DENTRO de un tx ya abierto (PERF-02). */
    async listByListIdWithinTx(tx: Tx, tenantId: number, listId: number): Promise<Field[]> {
        const rows = await this.repo.listByList(tx, tenantId, listId);
        return rows.map(toField);
    }

    async get(tenantId: number, listIdOrSlug: string, fieldIdOrSlug: string): Promise<Field> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const row = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.resolveField(tx, tenantId, listId, fieldIdOrSlug),
        );
        return toField(row);
    }

    /**
     * Valores distintos de un campo, ordenados por frecuencia desc — para el
     * autocomplete de filtros y conditions de automatizaciones. Tipos con
     * valor opaco/enumerado (select, checkbox, fechas, user, file, relation)
     * devuelven `[]`: sus pickers ya conocen las opciones por otra vía.
     * La clave JSONB se deriva del `field.id` numérico (whitelist implícita);
     * el `search` viaja SIEMPRE como parámetro bindeado (regla de oro nº 4).
     */
    async distinctValues(
        tenantId: number,
        listIdOrSlug: string,
        fieldIdOrSlug: string,
        search: string,
        limit: number,
        viewer?: AclSubject,
    ): Promise<Array<{ value: string; count: number }>> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const { row, settings } = await this.tenantDb.withTenant(tenantId, async (tx) => ({
            row: await this.resolveField(tx, tenantId, listId, fieldIdOrSlug),
            settings: ((await tx.select({ settings: lists.settings }).from(lists).where(eq(lists.id, listId)).limit(1))[0]
                ?.settings ?? {}) as Record<string, unknown>,
        }));
        const field = toField(row);
        if (NO_AUTOCOMPLETE_TYPES.has(field.type)) return [];

        // SEC-25 (v0.1.226): el autocompletado es una LECTURA de los valores de
        // la columna. Sin el ACL, alguien que no ve el campo (o sólo ve sus
        // registros) obtenía todos los valores distintos con su frecuencia.
        let scope: SQL | undefined;
        if (viewer) {
            const perms = effectivePermissions(settings, viewer);
            if (perms.fields_hidden.includes(field.slug)) return [];
            scope = scopeWhere(perms.view, viewer, assignmentKeys(settings));
        }

        const key = jsonbKeyForField(field.id);
        const value = sql<string>`${records.data} ->> ${key}`;
        const cap = Math.min(Math.max(Math.trunc(limit) || 50, 1), 100);
        const needle = search.trim() === '' ? null : `%${escapeLike(search.trim())}%`;

        return this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ value, count: sql<number>`count(*)::int` })
                .from(records)
                .where(
                    and(
                        eq(records.tenantId, tenantId),
                        eq(records.listId, listId),
                        isNull(records.deletedAt),
                        scope,
                        sql`${records.data} ->> ${key} is not null`,
                        sql`${records.data} ->> ${key} <> ''`,
                        needle === null ? undefined : sql`${records.data} ->> ${key} ilike ${needle}`,
                    ),
                )
                // Ordinales (`GROUP BY 1`): la clave llega como parámetro
                // bindeado y Postgres no unifica dos placeholders idénticos.
                .groupBy(sql`1`)
                .orderBy(sql`2 desc, 1`)
                .limit(cap),
        );
    }

    async create(tenantId: number, listIdOrSlug: string, input: CreateFieldInput): Promise<Field> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        const listId = list.id;
        // v0.1.525 — una columna de moneda sin moneda elegida nace en la de la
        // empresa (por su zona horaria), no en dólares.
        const moneyDefaults = input.type === 'currency' && input.config?.currency === undefined
            ? currencyFieldDefaults((await readTenantFormat(this.tenantDb, tenantId)).timezone)
            : {};
        let config = safeConfig(input.type, { ...moneyDefaults, ...(input.config ?? {}) });
        // v0.1.300 — ID automático: sin prefijo elegido, el de la lista («TIC»).
        if (input.type === 'autonumber' && config.prefix === undefined) {
            config = { ...config, prefix: suggestAutonumberPrefix(list.name) };
        }

        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            await this.assertThroughConfig(tx, tenantId, listId, input.type, config);
            if (input.type === 'button') await assertButtonConfigRefs(tx, tenantId, listId, null, config);
            if (input.type === 'approval') config = await normalizeApprovalFieldConfig(tx, tenantId, listId, config);
            config = await this.normalizeRules(tx, tenantId, listId, null, input.type, config);
            if (input.type === 'formula') config = await this.normalizeFormula(tx, tenantId, listId, null, config);
            const slug = await this.resolveNewSlug(tx, tenantId, listId, input.label, input.slug);
            const position = await this.repo.nextPosition(tx, tenantId, listId);
            return this.repo
                .insert(tx, {
                    tenantId,
                    listId,
                    slug,
                    label: input.label,
                    type: input.type,
                    config,
                    isRequired: input.is_required ?? false,
                    isUnique: input.is_unique ?? false,
                    isIndexed: input.is_indexed ?? false,
                    description: input.description ?? null,
                    position,
                })
                .catch((err: unknown) => {
                    // Doble envío: dos altas simultáneas con el mismo slug pasan
                    // el chequeo previo y la segunda choca con el índice único.
                    throw pgErrorCode(err) === '23505' ? slugConflict(slug) : err;
                })
                .then(async (inserted) => {
                    // v0.1.300 — los registros que YA existían se numeran en el orden
                    // en que se crearon (los nuevos los numera el trigger).
                    if (input.type === 'autonumber') await numberExistingRecords(tx, tenantId, listId, inserted.id, config);
                    return inserted;
                });
        });
        this.fieldsChanged(tenantId, listId);
        // v0.1.170 — un campo DERIVADO nuevo (computed/lookup/rollup) cambia
        // cómo se leen los records: sin esto la tabla mostraba "—" en la
        // columna nueva hasta recargar. v0.1.300 — y el ID automático numera los
        // registros que ya existían.
        if (!isDataField(input.type) || input.type === 'autonumber') this.realtime.records(tenantId, listId);
        return toField(row);
    }

    async update(
        tenantId: number,
        listIdOrSlug: string,
        fieldIdOrSlug: string,
        patch: UpdateFieldInput,
        /**
         * `internal`: la sincronización con la tienda (puede tocar sus propias columnas).
         * `mutateConfig` (v0.1.525): cambia la configuración partiendo de la que hay
         * AHORA, con la fila bloqueada; dos cambios a la vez no se pisan.
         */
        opts: { internal?: boolean; mutateConfig?: (config: Record<string, unknown>) => Record<string, unknown> } = {},
    ): Promise<Field> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        if (!opts.internal) {
            await this.assertStoreFieldPatch(tenantId, listId, fieldIdOrSlug, patch);
            await this.assertManagedFieldPatch(tenantId, listId, fieldIdOrSlug, patch);
        }

        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            let current = await this.resolveField(tx, tenantId, listId, fieldIdOrSlug);
            if (opts.mutateConfig) {
                await this.repo.lock(tx, tenantId, current.id);
                current = await this.resolveField(tx, tenantId, listId, String(current.id));
                patch = { ...patch, config: opts.mutateConfig((current.config ?? {}) as Record<string, unknown>) };
            }

            const changes: Partial<typeof import('../db/schema').fields.$inferInsert> = {};
            if (patch.label !== undefined) changes.label = patch.label;
            if (patch.is_required !== undefined) changes.isRequired = patch.is_required;
            if (patch.is_unique !== undefined) changes.isUnique = patch.is_unique;
            if (patch.position !== undefined) changes.position = patch.position;

            // Conversión de tipo: valida compatibilidad, arma la config del
            // tipo NUEVO y migra los datos existentes en la misma tx.
            const toType = patch.type as FieldType | undefined;
            if (toType !== undefined && toType !== current.type) {
                const fromType = current.type as FieldType;
                assertConvertible(fromType, toType);
                // La MISMA preparación que la vista previa (`convertPreview`).
                const conversion = await this.prepareConversion(tx, tenantId, listId, current, toType, patch.config ?? {});
                let newConfig = conversion.toConfig;
                newConfig = await this.normalizeRules(tx, tenantId, listId, current.id, toType, newConfig, current.config);
                if (toType === 'formula') newConfig = await this.normalizeFormula(tx, tenantId, listId, current.id, newConfig);
                changes.type = toType;
                changes.config = newConfig;
                // Fórmulas (A1): de fórmula a un tipo con datos se ESCRIBE el valor
                // calculado de cada registro (lo que se veía); de calculado a
                // fórmula no hay datos que mover.
                if (fromType === 'formula') await this.materializeFormula(tx, tenantId, listId, current.id, toType, newConfig);
                else if (toType !== 'formula') await migrateFieldData(tx, { tenantId, listId, fieldId: current.id }, fromType, toType, conversion);
            } else if (patch.config !== undefined) {
                changes.config = safeConfig(current.type as FieldType, patch.config);
                await this.assertThroughConfig(tx, tenantId, listId, current.type as FieldType, changes.config);
                if (current.type === 'button') await assertButtonConfigRefs(tx, tenantId, listId, current.id, changes.config);
                if (current.type === 'approval') changes.config = await normalizeApprovalFieldConfig(tx, tenantId, listId, changes.config);
                changes.config = await this.normalizeRules(tx, tenantId, listId, current.id, current.type as FieldType, changes.config, current.config);
                if (current.type === 'formula') changes.config = await this.normalizeFormula(tx, tenantId, listId, current.id, changes.config);
            }
            if (patch.is_indexed !== undefined) {
                changes.isIndexed = patch.is_indexed;
            }
            if (patch.description !== undefined) {
                changes.description = patch.description;
            }
            if (patch.slug !== undefined && patch.slug !== current.slug) {
                // SEC-47 — renombrar A `constructor` no (un campo
                // que ya se llamaba así sigue igual: aquí sólo llegan cambios).
                if (JS_RESERVED_SLUGS.includes(patch.slug)) throw reservedSlug(patch.slug);
                if (await this.repo.slugExists(tx, tenantId, listId, patch.slug, current.id)) {
                    throw slugConflict(patch.slug);
                }
                changes.slug = patch.slug;
                // El ACL de la lista oculta campos por slug: el cambio de
                // nombre interno viaja al ACL en la MISMA transacción (si no,
                // el campo quedaría a la vista de quien lo tenía oculto).
                const [listRow] = await tx
                    .select({ settings: lists.settings })
                    .from(lists)
                    .where(and(eq(lists.tenantId, tenantId), eq(lists.id, listId)))
                    .for('update');
                const nextSettings = renameHiddenFieldSlug(
                    (listRow?.settings ?? {}) as Record<string, unknown>,
                    current.slug,
                    patch.slug,
                );
                if (nextSettings) {
                    await tx.update(lists).set({ settings: nextSettings }).where(and(eq(lists.tenantId, tenantId), eq(lists.id, listId)));
                }
            }

            const updated = await this.repo.update(tx, tenantId, listId, current.id, changes);
            if (!updated) throw fieldNotFound(fieldIdOrSlug);
            return updated;
        });
        // Un cambio de schema (config/slug/required) afecta cómo se leen los
        // records → invalidamos fields Y records de la lista.
        this.fieldsChanged(tenantId, listId);
        this.realtime.records(tenantId, listId);
        return toField(row);
    }

    async remove(
        tenantId: number,
        listIdOrSlug: string,
        fieldIdOrSlug: string,
        /**
         * `internal`: lo borra el sistema (migraciones del pack de la tienda) —
         * de verdad, sin pasar por la papelera. Si no, va a la papelera con
         * sus valores intactos en los registros (las claves `f{id}` quedan).
         */
        opts: { internal?: boolean; userId?: number | null } = {},
    ): Promise<{ id: number; label: string }> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const marker = opts.internal ? null : await this.storeMarker(tenantId, listId);
        const locks = opts.internal ? new Map<number, ManagedFieldLock>() : managedFieldLockMap((await this.lists.get(tenantId, String(listId))).settings);
        const current = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.resolveField(tx, tenantId, listId, fieldIdOrSlug);
            if (marker && isMirrorField(marker, current.id)) {
                throw new BadRequestException({
                    code: 'store_field_locked',
                    message: `«${current.label}» viene ${mirrorFromPlace(marker)}: no se puede borrar mientras se sincronice.`,
                    data: { status: 400 },
                });
            }
            // v0.1.383 — una columna que escribe una sincronización (cobros,
            // suscripciones, registro de cobros, SLA) se deja de usar primero:
            // borrarla haría que la sincronización deje de escribir ese dato.
            const lock = locks.get(current.id);
            if (lock && !lock.deletable) {
                throw new BadRequestException({
                    code: 'managed_field_locked',
                    message: `«${current.label}» la escribe una sincronización: no se puede borrar mientras la use. ${lock.free_hint ?? ''}`.trim(),
                    data: { status: 400 },
                });
            }
            if (opts.internal) await this.repo.remove(tx, tenantId, listId, current.id);
            else await trashRow(tx, 'fields', tenantId, current.id, opts.userId ?? null);
            return current;
        });
        this.fieldsChanged(tenantId, listId);
        this.realtime.records(tenantId, listId);
        return { id: current.id, label: current.label };
    }

    async reorder(tenantId: number, listIdOrSlug: string, fieldIds: number[]): Promise<Field[]> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const rows = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const existing = await this.repo.existingIds(tx, tenantId, listId, fieldIds);
            if (existing.length !== fieldIds.length || new Set(fieldIds).size !== fieldIds.length) {
                throw new BadRequestException({
                    code: 'invalid_reorder',
                    message: 'field_ids debe contener ids únicos que pertenezcan a la lista',
                    data: { status: 400 },
                });
            }
            await this.repo.applyOrder(tx, tenantId, listId, fieldIds);
            return this.repo.listByList(tx, tenantId, listId);
        });
        this.fieldsChanged(tenantId, listId);
        return rows.map(toField);
    }

    /**
     * Agrega UNA opción a un select/multi_select (v0.1.214). Es lo que usa el
     * «Crear "x"» del selector de opciones de la tabla y la ficha: el plugin lo
     * tenía (`POST …/options`) y la nube nunca lo implementó, así que crear
     * una opción al vuelo fallaba. Una opción que ya existe no se duplica.
     *
     * En una lista de la tienda sólo las categorías y etiquetas aceptan una
     * opción nueva, y sólo si la empresa habilitó editarlas: la opción nueva se
     * CREA en WooCommerce al guardar el producto.
     */
    async appendOption(
        tenantId: number,
        listIdOrSlug: string,
        fieldIdOrSlug: string,
        input: { value: string; label?: string; color?: string },
    ): Promise<Field> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const current = await this.tenantDb.withTenant(tenantId, (tx) => this.resolveField(tx, tenantId, listId, fieldIdOrSlug));
        if (current.type !== 'select' && current.type !== 'multi_select') {
            throw new BadRequestException({
                code: 'invalid_field_type',
                message: 'Sólo los campos de selección tienen opciones.',
                data: { status: 400 },
            });
        }
        const typed = input.value.trim().slice(0, 190);
        let value = typed;
        if (value === '') {
            throw new BadRequestException({ code: 'invalid_option', message: 'La opción no puede estar vacía.', data: { status: 400 } });
        }
        const marker = await this.storeMarker(tenantId, listId);
        if (marker) {
            const slug = mirrorFieldKey(marker, current.id);
            // Tienda: sólo categorías y etiquetas. Sitio (v0.1.333): cualquier
            // taxonomía (`tax:…`) que la empresa habilitó; el término nuevo se
            // CREA en WordPress al guardar la entrada.
            const open =
                slug !== null &&
                marker.marker.write_back &&
                (marker.source === 'store'
                    ? ['categorias', 'etiquetas'].includes(slug) && storeEditableSlugs(marker.marker).includes(slug)
                    : slug.startsWith('tax:') && marker.marker.can_edit.includes(slug) && marker.marker.editable.includes(slug));
            if (slug !== null && !open) {
                throw new BadRequestException({
                    code: 'store_field_locked',
                    message: `«${current.label}» viene ${marker.source === 'store' ? 'de la tienda' : 'del sitio'}: sus opciones las define ${mirrorSourceName(marker)}.`,
                    data: { status: 400 },
                });
            }
            // El valor de una categoría/etiqueta de la tienda es su SLUG: la nueva
            // nace con el que le va a dar WordPress, así al volver de la tienda
            // es la misma opción (y no una copia con otro valor).
            if (slug !== null) value = wpTermSlug(value) || value;
        }
        const config = (current.config ?? {}) as Record<string, unknown>;
        const options = Array.isArray(config.options) ? (config.options as Array<Record<string, unknown>>) : [];
        if (options.some((o) => String(o.value) === value)) return this.get(tenantId, String(listId), String(current.id));
        const label = (input.label ?? '').trim().slice(0, 190) || typed;
        const color = typeof input.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.color) ? input.color : undefined;
        return this.update(
            tenantId,
            String(listId),
            String(current.id),
            {},
            {
                internal: true,
                // v0.1.525 — se suma a las opciones que haya en ese momento: con
                // la lista leída antes, dos personas creando opciones a la vez
                // recibían «creada» y sólo quedaba una.
                mutateConfig: (now) => {
                    const list = Array.isArray(now.options) ? (now.options as Array<Record<string, unknown>>) : [];
                    if (list.some((o) => String(o.value) === value)) return now;
                    return { ...now, options: [...list, { value, label, ...(color ? { color } : {}) }] };
                },
            },
        );
    }

    /** El marcador de lista espejo (tienda v0.1.213, sitio v0.1.333), o null si es una lista común. */
    private async storeMarker(tenantId: number, listId: number): Promise<MirrorListMarker | null> {
        const list = await this.lists.get(tenantId, String(listId));
        return readMirrorListMarker(list.settings);
    }

    /**
     * v0.1.383 — Una columna que escribe una sincronización (cobros, suscripciones,
     * registro de cobros, SLA) conserva lo que la sincronización necesita: el
     * tipo (el dato que se escribe tiene que entrar), ni obligatoria ni sin
     * repetidos (el alta la deja vacía y dos registros pueden tener el mismo
     * estado) y, en una selección, las opciones que ya tenía (se pueden
     * renombrar, pintar o sumar otras). El nombre, la descripción y el resto
     * de la configuración se cambian libremente.
     */
    private async assertManagedFieldPatch(
        tenantId: number,
        listId: number,
        fieldIdOrSlug: string,
        patch: UpdateFieldInput,
    ): Promise<void> {
        const list = await this.lists.get(tenantId, String(listId));
        const locks = managedFieldLockMap(list.settings);
        if (locks.size === 0) return;
        const current = await this.tenantDb.withTenant(tenantId, (tx) => this.resolveField(tx, tenantId, listId, fieldIdOrSlug));
        const lock = locks.get(current.id);
        if (!lock) return;
        const fail = (what: string): never => {
            throw new BadRequestException({
                code: 'managed_field_locked',
                message: `«${current.label}» la escribe una sincronización: ${what} ${lock.free_hint ?? ''}`.trim(),
                data: { status: 400 },
            });
        };
        if (patch.type !== undefined && patch.type !== current.type) fail('no se le puede cambiar el tipo.');
        if (patch.is_required === true && !current.isRequired) fail('no puede ser obligatoria (la llena la sincronización, no quien crea el registro).');
        if (patch.is_unique === true && !current.isUnique) fail('no puede ser «sin repetidos».');
        if (patch.config && (current.type === 'select' || current.type === 'multi_select')) {
            const values = (cfg: unknown): string[] => {
                const opts = (cfg as { options?: Array<{ value?: unknown }> } | null | undefined)?.options;
                return Array.isArray(opts) ? opts.map((o) => String(o?.value ?? '')) : [];
            };
            const next = new Set(values(patch.config));
            const gone = values(current.config).filter((v) => !next.has(v));
            if (gone.length > 0) fail('no se le pueden quitar opciones (puedes renombrarlas, pintarlas o sumar otras).');
        }
    }

    /**
     * Una columna que viene de la tienda (v0.1.213) sólo cambia de NOMBRE,
     * descripción, posición o índice: cambiarle el tipo, las opciones o el
     * nombre interno haría que la próxima sincronización no la reconozca (o
     * escriba valores que el campo ya no acepta).
     */
    private async assertStoreFieldPatch(
        tenantId: number,
        listId: number,
        fieldIdOrSlug: string,
        patch: UpdateFieldInput,
    ): Promise<void> {
        const marker = await this.storeMarker(tenantId, listId);
        if (!marker) return;
        const current = await this.tenantDb.withTenant(tenantId, (tx) => this.resolveField(tx, tenantId, listId, fieldIdOrSlug));
        if (!isMirrorField(marker, current.id)) return;
        const allowed = new Set(['label', 'description', 'position', 'is_indexed']);
        const touched = Object.entries(patch).filter(([k, v]) => v !== undefined && !allowed.has(k));
        // Reenviar el MISMO valor (un form que manda todo) no es un cambio.
        const same: Record<string, unknown> = {
            type: current.type,
            slug: current.slug,
            is_required: current.isRequired,
            is_unique: current.isUnique,
        };
        const real = touched.filter(([k, v]) => {
            if (k in same) return v !== same[k];
            if (k === 'config') return canonicalJson(v) !== canonicalJson(current.config ?? {});
            return true;
        });
        if (real.length === 0) return;
        throw new BadRequestException({
            code: 'store_field_locked',
            message: `«${current.label}» viene ${marker.source === 'store' ? 'de la tienda' : 'del sitio'}: sólo se le puede cambiar el nombre y la descripción.`,
            data: { status: 400 },
        });
    }

    /**
     * v0.1.525 — Con qué configuración queda el campo al convertirlo (sus
     * opciones, si no se mandaron) y lo que hace falta para leer sus valores.
     * Lo usan el cambio de tipo y su vista previa.
     */
    private async prepareConversion(
        tx: Tx,
        tenantId: number,
        listId: number,
        current: FieldRow,
        toType: FieldType,
        config: Record<string, unknown>,
    ): Promise<ConversionContext> {
        const from = current.type as FieldType;
        const ctx = await loadConversionContext(tx, tenantId, from, toType, (current.config ?? {}) as Record<string, unknown>, {});
        const defaults = toType === 'currency' && config.currency === undefined ? currencyFieldDefaults(ctx.format.timezone) : {};
        const toConfig = safeConfig(toType, { ...defaults, ...config });
        return withConversionOptions(tx, { tenantId, listId, fieldId: current.id }, from, toType, { ...ctx, toConfig });
    }

    /**
     * v0.1.525 — Qué pasaría con los valores guardados si el campo cambiara de
     * tipo: cuántos se conservan, cuántos quedarían vacíos y tres ejemplos.
     * Sólo lee, y cuenta con el mismo convertidor que el cambio de verdad.
     *
     * Los totales son de TODA la lista (la conversión la toca entera); los
     * ejemplos son datos de registros, así que sólo viajan a quien ve el campo
     * y todos los registros.
     */
    async convertPreview(
        tenantId: number,
        listIdOrSlug: string,
        fieldIdOrSlug: string,
        input: FieldConvertPreviewRequest,
        viewer?: AclSubject,
    ): Promise<FieldConvertPreview> {
        const listId = await this.resolveListId(tenantId, listIdOrSlug);
        const toType = input.type;
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.resolveField(tx, tenantId, listId, fieldIdOrSlug);
            const from = current.type as FieldType;
            assertConvertible(from, toType);
            // Un calculado que pasa a fórmula no guarda nada: no hay qué contar.
            if (from === toType || toType === 'formula') return new ConversionTally().result(false);

            const conversion = await this.prepareConversion(tx, tenantId, listId, current, toType, input.config ?? {});
            const preview = from === 'formula'
                ? await this.previewFormula(tx, tenantId, listId, current.id, toType, conversion.toConfig)
                : await previewFieldData(tx, { tenantId, listId, fieldId: current.id }, from, toType, conversion);
            if (!viewer) return preview;
            const [listRow] = await tx.select({ settings: lists.settings }).from(lists).where(eq(lists.id, listId)).limit(1);
            const perms = effectivePermissions((listRow?.settings ?? {}) as Record<string, unknown>, viewer);
            const seesAll = perms.view === 'all' && !perms.fields_hidden.includes(current.slug);
            return seesAll ? preview : { ...preview, emptied_examples: [], reduced_examples: [] };
        });
    }

    private async previewFormula(tx: Tx, tenantId: number, listId: number, fieldId: number, toType: FieldType, config: Record<string, unknown>): Promise<FieldConvertPreview> {
        const tally = new ConversionTally();
        for await (const batch of this.formulaConversion(tx, tenantId, listId, fieldId, toType, config)) {
            for (const r of batch) {
                // Evaluar la fórmula cuesta más que leer un valor: tope más bajo.
                if (tally.total >= PREVIEW_MAX_FORMULAS) return tally.result(true);
                tally.add({ value: r.val, reduced: r.reduced }, () => r.shown);
            }
        }
        return tally.result(false);
    }

    /**
     * Fórmulas (A1) — al convertir una fórmula en un campo con datos (texto,
     * número, fecha…), cada registro guarda el valor que la fórmula calculaba:
     * un número como número, en un texto lo que se LEÍA (con el formato de la
     * empresa). Por lotes, dentro de la misma transacción del cambio de tipo.
     */
    private async materializeFormula(
        tx: Tx,
        tenantId: number,
        listId: number,
        fieldId: number,
        toType: FieldType,
        config: Record<string, unknown>,
    ): Promise<void> {
        const key = jsonbKeyForField(fieldId);
        for await (const batch of this.formulaConversion(tx, tenantId, listId, fieldId, toType, config)) {
            const changes = batch.filter((r) => r.val !== null).map(({ id, val }) => ({ id, val }));
            if (changes.length === 0) continue;
            await tx.execute(sql`
                UPDATE records AS r
                SET data = jsonb_set(r.data, ARRAY[${key}::text], v.val)
                FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS v(id bigint, val jsonb)
                WHERE r.tenant_id = ${tenantId} AND r.list_id = ${listId} AND r.id = v.id`);
        }
    }

    /** Lo que calcula la fórmula en cada registro, ya con el tipo nuevo (`null` = no encaja). */
    private async *formulaConversion(
        tx: Tx,
        tenantId: number,
        listId: number,
        fieldId: number,
        toType: FieldType,
        config: Record<string, unknown>,
    ): AsyncGenerator<Array<{ id: number; val: unknown; shown: string; reduced: boolean }>> {
        const fields = (await this.repo.listByList(tx, tenantId, listId)).map(toField);
        const self = fields.find((f) => f.id === fieldId);
        if (!self) return;
        const plans = await this.through.plans(tx, tenantId, listId, fields);
        const rt = await buildFormulaRuntime(tx, tenantId, fields, plans);
        if (!rt) return;
        const byId = new Map(fields.map((f) => [f.id, f]));
        const targets = new Map(plans.map((p) => [p.field.id, p.targetField]));
        const display = formulaDisplayConfig(self, {
            fields: byId,
            throughTarget: (id) => {
                const t = targets.get(id);
                return t ? { type: t.type, config: t.config } : null;
            },
        });
        const format = {
            number_format: rt.env.numberFormat ?? 'comma_dot',
            date_format: rt.env.dateFormat ?? 'ymd',
            time_format: rt.env.timeFormat ?? 'h24',
            timezone: rt.env.timeZone,
        } as const;
        const displayField = { type: display.type === 'checkbox' ? 'checkbox' : display.type, config: display.config };
        const key = jsonbKeyForField(fieldId);
        const spec = { type: toType, config: { ...config, validation: undefined }, is_required: false };
        const computed = fields.filter((f) => f.type === 'computed');
        const conversion: ConversionContext = {
            fromConfig: display.config,
            toConfig: config,
            format: { ...format, timezone: format.timezone ?? null },
            userNames: new Map(),
            members: new Map(),
            teamNames: new Map(),
            teams: new Map(),
        };
        let cursor = 0;
        for (;;) {
            const batch = await tx
                .select({
                    id: records.id,
                    data: records.data,
                    createdAt: records.createdAt,
                    updatedAt: records.updatedAt,
                    createdBy: records.createdBy,
                    updatedBy: records.updatedBy,
                })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), eq(records.listId, listId), isNull(records.deletedAt), sql`${records.id} > ${cursor}`))
                .orderBy(records.id)
                .limit(CONVERT_BATCH);
            if (batch.length === 0) break;
            cursor = batch[batch.length - 1]!.id;
            const rows = await this.through.attach(tx, tenantId, plans, batch.map((r) => ({ ...r, data: r.data as Record<string, unknown> })), fields);
            const out: Array<{ id: number; val: unknown; shown: string; reduced: boolean }> = [];
            for (const r of rows) {
                const data = { ...r.data };
                for (const c of computed) data[jsonbKeyForField(c.id)] = evaluateComputed(c, fields, (id) => data[jsonbKeyForField(id)] ?? null);
                const value = applyRowFormulas(fields, { data }, rt).data[key];
                if (value === null || value === undefined) continue;
                const textual = toType === 'text' || toType === 'long_text';
                const shown = formatEmailFieldValue(displayField as never, value, format);
                if (textual) {
                    const res = validateFieldValue(spec, shown);
                    out.push({ id: r.id, val: res.ok ? (res.value ?? null) : null, shown, reduced: false });
                } else {
                    // El mismo convertidor que un campo guardado de ese tipo.
                    const res = convertFieldValue(displayField.type as FieldType, toType, value, conversion);
                    out.push({ id: r.id, val: res.value ?? null, shown, reduced: res.reduced });
                }
            }
            yield out;
            if (batch.length < CONVERT_BATCH) break;
        }
    }

    /** Resuelve el list_id validando pertenencia al tenant (404 si no existe). */
    private async resolveListId(tenantId: number, listIdOrSlug: string): Promise<number> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        return list.id;
    }

    private async resolveField(
        tx: Tx,
        tenantId: number,
        listId: number,
        fieldIdOrSlug: string,
    ): Promise<FieldRow> {
        const row = /^\d+$/.test(fieldIdOrSlug)
            ? await this.repo.findById(tx, tenantId, listId, Number(fieldIdOrSlug))
            : await this.repo.findBySlug(tx, tenantId, listId, fieldIdOrSlug);
        if (!row) throw fieldNotFound(fieldIdOrSlug);
        return row;
    }

    private async resolveNewSlug(
        tx: Tx,
        tenantId: number,
        listId: number,
        label: string,
        provided?: string,
    ): Promise<string> {
        // SEC-47 — un slug pedido que es un nombre de JavaScript
        // (`constructor`) se genera como si no lo hubieran pedido: por HTTP ya
        // lo rechaza el schema; esto cubre a quien crea campos por dentro
        // (importaciones, plantillas, el asistente).
        if (provided !== undefined && !JS_RESERVED_SLUGS.includes(provided)) {
            if (await this.repo.slugExists(tx, tenantId, listId, provided)) {
                throw slugConflict(provided);
            }
            return provided;
        }
        const base = ensureFieldSlug(slugify(provided ?? label));
        for (let i = 0; i < 1000; i++) {
            const candidate = i === 0 ? base : ensureFieldSlug(`${base.slice(0, 60)}_${i + 1}`);
            if (!(await this.repo.slugExists(tx, tenantId, listId, candidate))) {
                return candidate;
            }
        }
        throw new ConflictException('No se pudo generar un slug de campo disponible');
    }
}

/**
 * Tipos SIN autocomplete de valores (paridad con el plugin): el valor es
 * opaco (file, relation, user), booleano o enumerado por config (select).
 */
const NO_AUTOCOMPLETE_TYPES: ReadonlySet<string> = new Set([
    'select',
    'multi_select',
    'checkbox',
    'date',
    'datetime',
    'file',
    'relation',
    'user',
    'computed',
    'lookup',
    'rollup',
    'time_tracked',
    'formula',
    'checklist_progress',
    // v0.1.158 — numéricos puros: sugerir "90" no ayuda a nadie (el
    // teléfono SÍ queda con autocomplete: buscar por prefijo es útil).
    'rating',
    'percent',
    'duration',
    'button',
    // C5 — el estado de una aprobación (catálogo fijo).
    'approval',
]);

/**
 * C5 — Config de un campo «Aprobación»: el flujo tiene que ser de ESTA lista
 * (o ninguno = la última solicitud de cualquier flujo) y las opciones son
 * SIEMPRE el catálogo de estados (etiqueta y color), así la tabla, los filtros
 * y el agrupado lo pintan como una selección sin depender de lo que mande el
 * navegador.
 */
async function normalizeApprovalFieldConfig(
    tx: Tx,
    tenantId: number,
    listId: number,
    config: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const flowId = readApprovalFlowId(config);
    if (flowId !== null) {
        const [row] = await tx
            .select({ id: approvalFlows.id })
            .from(approvalFlows)
            .where(and(eq(approvalFlows.tenantId, tenantId), eq(approvalFlows.listId, listId), eq(approvalFlows.id, flowId)))
            .limit(1);
        if (!row) {
            throw new BadRequestException({
                code: 'invalid_approval_flow_ref',
                message: 'El flujo de aprobación elegido no existe en esta lista.',
                data: { status: 400, errors: { approval_flow_id: 'No es de esta lista' } },
            });
        }
    }
    return { approval_flow_id: flowId, options: APPROVAL_FIELD_OPTIONS.map((o) => ({ ...o })) };
}

/** Escapa los metacaracteres de LIKE/ILIKE (`%`, `_`, `\`). */
function escapeLike(s: string): string {
    return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function toField(row: FieldRow): Field {
    return {
        id: row.id,
        list_id: row.listId,
        slug: row.slug,
        label: row.label,
        type: row.type as FieldType,
        config: row.config,
        is_required: row.isRequired,
        is_unique: row.isUnique,
        is_indexed: row.isIndexed,
        // El título se DERIVA de los settings de la lista (ver `list()`); en
        // las lecturas internas no hace falta y queda en false.
        is_primary: false,
        position: row.position,
        created_at: row.createdAt.toISOString(),
        description: row.description ?? null,
    };
}

/** Valida la config contra el schema del tipo; 400 legible si no cuadra. */
function safeConfig(type: FieldType, config: unknown): Record<string, unknown> {
    try {
        return parseFieldConfig(type, config);
    } catch {
        throw new BadRequestException({
            code: 'invalid_field_config',
            message: `Revisa los ajustes del campo: hay uno que no es válido`,
            data: { status: 400, errors: { config: 'No cumple el schema del tipo' } },
        });
    }
}

function ensureFieldSlug(slug: string): string {
    // Paquete B: también los nombres de JavaScript («Constructor» → `campo_constructor`).
    return safeNewFieldSlug(slug);
}

function reservedSlug(slug: string): BadRequestException {
    return new BadRequestException({
        code: 'slug_reserved',
        message: `El nombre interno «${slug}» está reservado por el sistema`,
        data: { status: 400, errors: { slug: 'Slug reservado por el sistema' } },
    });
}

function slugConflict(slug: string): ConflictException {
    return new ConflictException({
        code: 'slug_taken',
        message: `Ya hay un campo con el nombre interno «${slug}» en esta lista`,
        data: { status: 409, errors: { slug: 'Ya está en uso' } },
    });
}

function fieldNotFound(idOrSlug: string): NotFoundException {
    return new NotFoundException({
        code: 'field_not_found',
        message: `Campo '${idOrSlug}' no encontrado`,
        data: { status: 404 },
    });
}

/** Tope de la vista previa cuando el origen es una fórmula (hay que evaluarla registro por registro). */
const PREVIEW_MAX_FORMULAS = 20_000;

/** Qué se puede convertir en qué: la tabla vive en shared (la misma que ofrece la pantalla). */
function assertConvertible(from: FieldType, to: FieldType): void {
    const message = fieldConversionError(from, to);
    if (message !== null && from !== to) throw new BadRequestException({ code: 'type_not_convertible', message, data: { status: 400 } });
}

/** JSON con claves ordenadas: JSONB reordena las claves, así que el orden no es un cambio. */
function canonicalJson(v: unknown): string {
    return JSON.stringify(v, (_k, val: unknown) =>
        val && typeof val === 'object' && !Array.isArray(val)
            ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
            : val,
    );
}

/** El slug que WordPress le da a un término (`sanitize_title`, lo esencial). */
export function wpTermSlug(name: string): string {
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 190);
}

/**
 * v0.1.300 — Numera los registros VIVOS de la lista que todavía no tienen ID, en el
 * orden en que se crearon (con el reinicio por año en el reloj de la
 * empresa), y deja el contador de cada período en el siguiente número. UNA
 * sentencia: un `UPDATE … FROM` con `row_number()` y el upsert de los
 * contadores sobre lo que devolvió (los registros nuevos los numera el
 * trigger `imcrm_records_autonumber`, que toma la misma fila del contador).
 */
export async function numberExistingRecords(
    tx: Tx,
    tenantId: number,
    listId: number,
    fieldId: number,
    config: Record<string, unknown>,
): Promise<void> {
    const key = jsonbKeyForField(fieldId);
    const settings = autonumberSettings(config);
    const cfg = JSON.stringify(config);
    // La zona sólo hace falta si reinicia por año (y se valida contra el
    // catálogo de Postgres: una zona inválida no puede tirar el alta).
    const tz = settings.yearly
        ? sql`(SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = z.v) THEN z.v ELSE 'UTC' END
               FROM (SELECT coalesce(nullif(t.settings #>> '{format,timezone}', ''), 'UTC') AS v FROM tenants t WHERE t.id = ${tenantId}) z)`
        : sql`'UTC'`;
    const period = settings.yearly ? sql`extract(year FROM (r.created_at AT TIME ZONE ${tz}))::integer` : sql`0`;
    // El trigger descarta los números que no puso él; acá los pone esta
    // sentencia (en orden de creación), así que se le pide que los respete.
    await tx.execute(sql`select set_config('app.keep_autonumber', 'on', true)`);
    await tx.execute(sql`
        WITH ranked AS (
            SELECT r.id, ${period} AS period,
                   row_number() OVER (PARTITION BY ${period} ORDER BY r.created_at, r.id) AS rn
            FROM records r
            WHERE r.tenant_id = ${tenantId} AND r.list_id = ${listId} AND r.deleted_at IS NULL
              AND coalesce(r.data ->> ${key}, '') = ''
        ),
        upd AS (
            UPDATE records r
            SET data = jsonb_set(r.data, ARRAY[${key}::text], to_jsonb(imcrm_autonumber_text(${cfg}::jsonb, ${settings.start}::bigint + ranked.rn - 1, ranked.period)))
            FROM ranked
            WHERE r.id = ranked.id
            RETURNING ranked.period
        )
        INSERT INTO autonumber_counters (tenant_id, field_id, period, next_value)
        SELECT ${tenantId}, ${fieldId}, upd.period, ${settings.start}::bigint + count(*)
        FROM upd
        GROUP BY upd.period
        ON CONFLICT (field_id, period) DO UPDATE SET next_value = GREATEST(autonumber_counters.next_value, EXCLUDED.next_value)`);
    await tx.execute(sql`select set_config('app.keep_autonumber', 'off', true)`);
}

/**
 * A7 — El valor de una regla de «Mostrar sólo si…» con la forma que espera el
 * operador: una lista para «es alguno de», sí/no para una casilla, un número
 * para los numéricos, y una opción que exista para las selecciones.
 */
function normalizeShowIfValue(
    type: string,
    op: string,
    value: unknown,
    label: string,
    fail: (key: string, message: string) => never,
): unknown {
    if (type === 'checkbox') return value === true || value === 'true' || value === 1 || value === '1';
    const list = op === 'in' || op === 'nin';
    const items = (Array.isArray(value) ? value : [value]).filter((v) => v !== null && v !== undefined && v !== '');
    if (items.length === 0) return fail('show_if', `Falta el valor de la regla sobre «${label}».`);
    if (['number', 'currency', 'percent', 'rating', 'duration'].includes(type)) {
        const nums = items.map((v) => (typeof v === 'number' ? v : Number(v)));
        if (nums.some((n) => !Number.isFinite(n))) fail('show_if', `El valor de la regla sobre «${label}» tiene que ser un número.`);
        return list ? nums : nums[0];
    }
    const texts = items.map((v) => String(v));
    if (type === 'date' && texts.some((t) => !/^\d{4}-\d{2}-\d{2}$/.test(t))) {
        fail('show_if', `El valor de la regla sobre «${label}» tiene que ser una fecha.`);
    }
    return list ? texts : texts[0];
}
