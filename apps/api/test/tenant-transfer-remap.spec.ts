import { describe, expect, it } from 'vitest';
import { parseViewConfig } from '@imagina-base/shared';
import {
    buildConditionFieldIndex,
    emptyMaps,
    mapId,
    remapAutomation,
    remapConditionValue,
    remapFormConfig,
    remapIdConditions,
    remapJson,
    remapListSettings,
    remapNavSettings,
    remapRecordData,
    remapRichDoc,
    remapViewConfig,
    remapWidgetConfig,
    type AutomationRemapReport,
    type ConditionRemapReport,
    type IdMaps,
} from '../src/platform/tenant-transfer.remap';

/**
 * v0.1.197 — el re-mapeo de ids es la pieza donde un descuido no falla
 * ruidosamente: deja una referencia apuntando a la fila de OTRA empresa. Por
 * eso es pura y se prueba sola.
 */

function maps(): IdMaps {
    const m = emptyMaps();
    m.list.set(1, 101).set(2, 102);
    m.field.set(10, 110).set(11, 111).set(12, 112);
    m.record.set(20, 120).set(21, 121);
    m.user.set(30, 130).set(31, 131);
    m.attachment.set(40, 140).set(41, 141);
    m.connection.set(50, 150);
    m.template.set(60, 160);
    m.view.set(70, 170);
    return m;
}

describe('mapId', () => {
    it('traduce números y cadenas numéricas, y devuelve null si no está', () => {
        const m = maps();
        expect(mapId(m.list, 1)).toBe(101);
        expect(mapId(m.list, '2')).toBe(102);
        expect(mapId(m.list, 999)).toBeNull();
        expect(mapId(m.list, null)).toBeNull();
        expect(mapId(m.list, 'hola')).toBeNull();
    });
});

describe('remapJson', () => {
    it('v0.1.368 — los planes de «Suscribir al enviar» de un formulario apuntan a los planes nuevos', () => {
        const m = maps();
        m.subscriptionPlan.set(80, 180).set(81, 181);
        const out = remapJson({ settings: { subscription: { enabled: true, plan_ids: [81, 80, 999] }, payment: { connection_id: 50 } } }, m);
        expect(out).toEqual({ settings: { subscription: { enabled: true, plan_ids: [181, 180] }, payment: { connection_id: 150 } } });
    });

    it('traduce las claves por convención, incluso anidadas', () => {
        const out = remapJson(
            {
                group_by_field_id: 10,
                date_field_id: null,
                column_field_ids: [10, 11, 999],
                nested: { target_list_id: 2, inputs: [11, 12] },
            },
            maps(),
        );
        expect(out).toEqual({
            group_by_field_id: 110,
            date_field_id: null,
            // El campo muerto se cae del array en vez de quedar apuntando al
            // id viejo (que en el destino es de otra empresa).
            column_field_ids: [110, 111],
            nested: { target_list_id: 102, inputs: [111, 112] },
        });
    });

    it('v0.1.468 — el filtro de la tabla de ítems de un documento apunta a los campos nuevos', () => {
        const out = remapJson(
            {
                blocks: [
                    {
                        type: 'items',
                        source: { relation_field_id: 11, direction: 'reverse', list_id: 2 },
                        filter_tree: {
                            type: 'group',
                            logic: 'and',
                            children: [
                                { type: 'condition', field_id: 12, op: 'nin', value: ['pagada', 'anulada'] },
                                { type: 'group', logic: 'or', children: [{ type: 'condition', field_id: 10, op: 'gt', value: 0 }] },
                            ],
                        },
                    },
                ],
            },
            maps(),
        );
        expect(out).toEqual({
            blocks: [
                {
                    type: 'items',
                    source: { relation_field_id: 111, direction: 'reverse', list_id: 102 },
                    filter_tree: {
                        type: 'group',
                        logic: 'and',
                        children: [
                            { type: 'condition', field_id: 112, op: 'nin', value: ['pagada', 'anulada'] },
                            { type: 'group', logic: 'or', children: [{ type: 'condition', field_id: 110, op: 'gt', value: 0 }] },
                        ],
                    },
                },
            ],
        });
    });

    it('traduce las claves con nombre propio y conserva `list_id: 0`', () => {
        const out = remapJson(
            [
                { connection_id: 50, default_template_id: 60, view_id: 70 },
                // Widget de CONTENIDO de un tablero: 0 = "sin lista".
                { type: 'heading', list_id: 0 },
                { type: 'kpi', list_id: 1, related_lists: [1, 2, 999] },
            ],
            maps(),
        );
        expect(out).toEqual([
            { connection_id: 150, default_template_id: 160, view_id: 170 },
            { type: 'heading', list_id: 0 },
            { type: 'kpi', list_id: 101, related_lists: [101, 102] },
        ]);
    });

    it('v0.1.287 — config de vista: segundo agrupado y colores condicionales (condición y celda)', () => {
        const out = remapJson(
            {
                group_by_field_id: 10,
                sub_group_by_field_id: 11,
                frozen_columns: 2,
                color_rules: [
                    { id: 'r1', enabled: true, condition: { type: 'condition', field_id: 10, op: 'eq', value: 'baja' }, color: 'red', target: 'row' },
                    { id: 'r2', enabled: true, condition: { type: 'condition', field_id: 12, op: 'is_null' }, color: 'amber', target: 'cell', cell_field_id: 11 },
                ],
            },
            maps(),
        );
        expect(out).toEqual({
            group_by_field_id: 110,
            sub_group_by_field_id: 111,
            frozen_columns: 2,
            color_rules: [
                { id: 'r1', enabled: true, condition: { type: 'condition', field_id: 110, op: 'eq', value: 'baja' }, color: 'red', target: 'row' },
                { id: 'r2', enabled: true, condition: { type: 'condition', field_id: 112, op: 'is_null' }, color: 'amber', target: 'cell', cell_field_id: 111 },
            ],
        });
    });

    it('v0.1.297 — kanban: ids de campo por convención y columnas/carriles por PERSONA con el mapa de usuarios', () => {
        // Columnas por etapa (select) y carriles por vendedor (user).
        const types = new Map<number, string>([[10, 'select'], [11, 'user'], [12, 'currency']]);
        const out = remapViewConfig(
            {
                group_by_field_id: 10,
                kanban_lane_field_id: 11,
                kanban_value_field_id: 12,
                kanban_collapsed_lanes: ['30', '999', '__null__'],
                kanban_wip_limits: [{ column: 'ganado', limit: 5 }],
                kanban_move_rules: [{ column: 'perdido', required_field_ids: [12, 999] }],
            },
            types,
            maps(),
        );
        expect(out).toEqual({
            group_by_field_id: 110,
            kanban_lane_field_id: 111,
            kanban_value_field_id: 112,
            // El 999 no viajó: se descarta (si no, el plegado sería de OTRA persona).
            kanban_collapsed_lanes: ['130', '__null__'],
            // Columnas por un select: su value no cambia.
            kanban_wip_limits: [{ column: 'ganado', limit: 5 }],
            kanban_move_rules: [{ column: 'perdido', required_field_ids: [112] }],
        });
        // Columnas por persona: las claves de columna también se traducen.
        const byUser = remapViewConfig(
            { group_by_field_id: 11, kanban_wip_limits: [{ column: '31', limit: 3 }, { column: '999', limit: 1 }], kanban_hidden_columns: ['30'] },
            types,
            maps(),
        );
        expect(byUser).toEqual({ group_by_field_id: 111, kanban_wip_limits: [{ column: '131', limit: 3 }], kanban_hidden_columns: ['130'] });
    });

    it('B2 — carga de trabajo: campos por convención y personas visibles por el mapa de usuarios', () => {
        const types = new Map<number, string>([[10, 'user'], [11, 'date'], [12, 'number']]);
        const out = remapViewConfig(
            {
                workload_person_field_id: 10,
                workload_start_field_id: 11,
                workload_end_field_id: 999,
                workload_estimate_field_id: 12,
                workload_metric: 'estimate',
                workload_user_ids: [31, 999, 30],
            },
            types,
            maps(),
        );
        expect(out).toEqual({
            workload_person_field_id: 110,
            workload_start_field_id: 111,
            // Un campo que no viajó queda en null (no apunta a otro).
            workload_end_field_id: null,
            workload_estimate_field_id: 112,
            workload_metric: 'estimate',
            // La persona 999 no viajó: se descarta (si no, se vería a OTRA).
            workload_user_ids: [131, 130],
        });
        // C1 — el filtro por equipo: traducido; un equipo que no viajó se quita.
        const m = maps();
        m.team.set(5, 105);
        expect(remapViewConfig({ workload_person_field_id: 10, workload_team_id: 5 }, types, m)).toEqual({ workload_person_field_id: 110, workload_team_id: 105 });
        expect(remapViewConfig({ workload_person_field_id: 10, workload_team_id: 6 }, types, m)).toEqual({ workload_person_field_id: 110 });
    });

    it('C1 — el paso de aprobación «Un equipo» apunta al equipo NUEVO (y a ninguno si no viajó)', () => {
        const m = maps();
        m.team.set(5, 105);
        const config = {
            steps: [
                { id: 's1', approver: { type: 'team', team_id: 5 }, mode: 'all' },
                { id: 's2', approver: { type: 'team', team_id: 6 } },
                { id: 's3', approver: { type: 'users', approver_user_ids: [30, 999] } },
            ],
        };
        expect(remapJson(config, m)).toEqual({
            steps: [
                { id: 's1', approver: { type: 'team', team_id: 105 }, mode: 'all' },
                // Un equipo que no viajó no apunta al equipo de OTRA empresa.
                { id: 's2', approver: { type: 'team', team_id: null } },
                { id: 's3', approver: { type: 'users', approver_user_ids: [130] } },
            ],
        });
    });

    it('v0.1.455 — condición, archivo, avisos, turnos y copias apuntan a lo NUEVO', () => {
        const m = maps();
        m.team.set(5, 105);
        const trigger = { match_filter: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 10, op: 'eq', value: 'x' }] }, file_field_id: 11 };
        expect(remapJson(trigger, m)).toEqual({
            match_filter: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 110, op: 'eq', value: 'x' }] },
            file_field_id: 111,
        });
        const actions = [
            { type: 'notify_in_app', config: { title: 'Hola', notify_user_ids: [30, 999], person_field_ids: [10, 999], notify_team_ids: [5, 6] } },
            { type: 'assign_round_robin', config: { person_field_id: 12, assignee_user_ids: [31, 30, 999], team_id: 5 } },
            { type: 'copy_record', config: { target_list_id: 2, link_field_id: 11, values: { titulo: '{{titulo}}' } } },
        ];
        expect(remapJson(actions, m)).toEqual([
            { type: 'notify_in_app', config: { title: 'Hola', notify_user_ids: [130], person_field_ids: [110], notify_team_ids: [105] } },
            { type: 'assign_round_robin', config: { person_field_id: 112, assignee_user_ids: [131, 130], team_id: 105 } },
            { type: 'copy_record', config: { target_list_id: 102, link_field_id: 111, values: { titulo: '{{titulo}}' } } },
        ]);
    });

    it('v0.1.460 — «Según el valor de…», «Preguntarle a la IA» y «Si este paso falla» apuntan a los campos NUEVOS', () => {
        const m = maps();
        const actions = [
            {
                type: 'switch',
                config: {
                    source_field_id: 10,
                    cases: [{ label: 'A', op: 'eq', value: 'a', actions: [{ type: 'notify_in_app', config: { person_field_ids: [12] } }] }],
                    default_actions: [{ type: 'assign_round_robin', config: { person_field_id: 12, assignee_user_ids: [30] } }],
                },
            },
            {
                type: 'ask_ai',
                config: { instruction: 'Clasifica', output: 'fields', choices_field_id: 11, save_field_id: 12, items: [{ key: 'nit', field_id: 10 }] },
                on_error: { mode: 'steps', actions: [{ type: 'notify_in_app', config: { notify_user_ids: [31], person_field_ids: [12] } }] },
            },
        ];
        expect(remapJson(actions, m)).toEqual([
            {
                type: 'switch',
                config: {
                    source_field_id: 110,
                    cases: [{ label: 'A', op: 'eq', value: 'a', actions: [{ type: 'notify_in_app', config: { person_field_ids: [112] } }] }],
                    default_actions: [{ type: 'assign_round_robin', config: { person_field_id: 112, assignee_user_ids: [130] } }],
                },
            },
            {
                type: 'ask_ai',
                config: { instruction: 'Clasifica', output: 'fields', choices_field_id: 111, save_field_id: 112, items: [{ key: 'nit', field_id: 110 }] },
                on_error: { mode: 'steps', actions: [{ type: 'notify_in_app', config: { notify_user_ids: [131], person_field_ids: [112] } }] },
            },
        ]);
    });

    it('B4 — calendario: fin, fuentes adicionales, campo de color y reglas por convención', () => {
        const types = new Map<number, string>([[10, 'datetime'], [11, 'datetime'], [12, 'select']]);
        const out = remapViewConfig(
            {
                date_field_id: 10,
                calendar_end_field_id: 11,
                calendar_color_field_id: 12,
                calendar_sources: [
                    { id: 's2', start_field_id: 11, end_field_id: 999, color: 'red' },
                    { id: 's3', start_field_id: 999 },
                ],
                calendar_hidden_sources: ['s2'],
                color_rules: [{ id: 'r1', condition: { type: 'condition', field_id: 12, op: 'eq', value: 'x' }, color: 'gray' }],
            },
            types,
            maps(),
        );
        expect(out).toEqual({
            date_field_id: 110,
            calendar_end_field_id: 111,
            calendar_color_field_id: 112,
            // Un campo que no viajó queda en null: la lectura de la vista descarta esa fuente.
            calendar_sources: [
                { id: 's2', start_field_id: 111, end_field_id: null, color: 'red' },
                { id: 's3', start_field_id: null },
            ],
            calendar_hidden_sources: ['s2'],
            color_rules: [{ id: 'r1', condition: { type: 'condition', field_id: 112, op: 'eq', value: 'x' }, color: 'gray' }],
        });
        const cfg = parseViewConfig('calendar', out);
        expect(cfg.calendar_sources).toEqual([{ id: 's2', start_field_id: 111, end_field_id: null, color: 'red' }]);
    });

    it('D5 — agenda: mapeo de campos, personas, calendarios, preguntas y el disparador por página', () => {
        const m = maps();
        m.bookingPage.set(80, 180);
        const cfg = remapJson(
            {
                mapping: { start_field_id: 10, person_field_id: 11, status_field_id: 999, status_confirmed: 'confirmada' },
                staff: [
                    { id: 'stfana', kind: 'user', staff_user_id: 30, connection_id: 50, services: ['svcconsulta'] },
                    { id: 'stfvieja', kind: 'user', staff_user_id: 99, connection_id: null },
                    { id: 'stfsala', kind: 'resource', staff_user_id: null, option_value: 'sala_1' },
                ],
                questions: [{ id: 'qqqq1', type: 'field', field_id: 12, show_if: { field_id: 10, op: 'is_not_empty' } }],
            },
            m,
        );
        expect(cfg).toEqual({
            mapping: { start_field_id: 110, person_field_id: 111, status_field_id: null, status_confirmed: 'confirmada' },
            staff: [
                { id: 'stfana', kind: 'user', staff_user_id: 130, connection_id: 150, services: ['svcconsulta'] },
                // La persona que no viajó queda sin elegir (no apunta a la de OTRA empresa).
                { id: 'stfvieja', kind: 'user', staff_user_id: null, connection_id: null },
                { id: 'stfsala', kind: 'resource', staff_user_id: null, option_value: 'sala_1' },
            ],
            questions: [{ id: 'qqqq1', type: 'field', field_id: 112, show_if: { field_id: 110, op: 'is_not_empty' } }],
        });
        expect(remapJson({ booking_page_id: 80, events: ['booked'] }, m)).toEqual({ booking_page_id: 180, events: ['booked'] });
    });

    it('v0.1.356 — formulario: reglas Y/O, saltos y pantallas finales apuntan a los campos NUEVOS', () => {
        const out = remapJson(
            {
                items: [
                    { id: 'aaaa1', type: 'field', field_id: 10 },
                    { id: 'aaaa2', type: 'field', field_id: 12, show_if: { match: 'any', rules: [{ field_id: 10, op: 'eq', value: 'x' }, { field_id: 11, op: 'gt', value: 3 }] } },
                ],
                settings: {
                    jumps: [{ id: 'jjjj1', from: 'start', when: { match: 'all', rules: [{ field_id: 11, op: 'is_empty' }] }, to: 'ending:fin01' }],
                    endings: [{ id: 'fin01', title: 'Hola {{nombre}}', when: { field_id: 12, op: 'lt', value: 18 } }],
                },
            },
            maps(),
        ) as { items: Array<{ show_if?: { rules: Array<{ field_id: number }> } }>; settings: { jumps: Array<{ when: { rules: Array<{ field_id: number }> }; to: string }>; endings: Array<{ title: string; when: { field_id: number } }> } };
        expect(out.items[1]!.show_if!.rules.map((r) => r.field_id)).toEqual([110, 111]);
        expect(out.settings.jumps[0]!.when.rules[0]!.field_id).toBe(111);
        // Los destinos y los textos no son ids: quedan iguales.
        expect(out.settings.jumps[0]!.to).toBe('ending:fin01');
        expect(out.settings.endings[0]!.when.field_id).toBe(112);
        expect(out.settings.endings[0]!.title).toBe('Hola {{nombre}}');
    });

    it('v0.1.357 — formulario: los cálculos, el campo donde se guardan y la imagen de la bienvenida apuntan a lo NUEVO', () => {
        const out = remapJson(
            {
                settings: {
                    calcs: [{ id: 'calc1', key: 'puntaje', parts: [{ field_id: 10, points: { empresa: 5 } }, { field_id: 11, multiplier: 2 }], save_field_id: 12 }],
                    jumps: [{ id: 'jjjj1', from: 'start', when: { calc: 'puntaje', op: 'gt', value: 7 }, to: 'end' }],
                    welcome: { enabled: true, file_id: 40 },
                },
            },
            maps(),
        ) as {
            settings: {
                calcs: Array<{ key: string; parts: Array<{ field_id: number; points?: Record<string, number> }>; save_field_id: number }>;
                jumps: Array<{ when: { calc: string; value: number } }>;
                welcome: { file_id: number };
            };
        };
        const c = out.settings.calcs[0]!;
        expect(c.parts.map((p) => p.field_id)).toEqual([110, 111]);
        expect(c.save_field_id).toBe(112);
        // Los puntos van por el valor de la opción (no son ids) y la regla mira el cálculo por su nombre.
        expect(c.parts[0]!.points).toEqual({ empresa: 5 });
        expect(out.settings.jumps[0]!.when).toEqual({ calc: 'puntaje', op: 'gt', value: 7 });
        expect(out.settings.welcome.file_id).toBe(140);
    });

    it('deja intactos los slugs y los valores que no son referencias', () => {
        const out = remapJson({ field: 'estado', op: 'eq', value: 10 }, maps());
        expect(out).toEqual({ field: 'estado', op: 'eq', value: 10 });
    });
});

describe('remapRecordData', () => {
    const types = new Map<number, string>([
        [10, 'text'],
        [11, 'file'],
        [12, 'user'],
    ]);

    it('traduce las claves f{id} y los valores de file/user', () => {
        const out = remapRecordData({ f10: 'Acme', f11: [40, 41, 999], f12: 30 }, types, maps());
        expect(out).toEqual({ f110: 'Acme', f111: [140, 141], f112: 130 });
    });

    it('descarta el valor de un campo que no viajó', () => {
        const out = remapRecordData({ f10: 'Acme', f99: 'huérfano' }, types, maps());
        expect(out).toEqual({ f110: 'Acme' });
    });

    it('sin catálogo de tipos sólo traduce las claves (diff de actividad)', () => {
        // El diff guarda `{from,to}` por campo: sus valores NO son valores de
        // campo, así que traducirlos los rompería.
        const out = remapRecordData({ f10: { from: 'a', to: 'b' } }, new Map(), maps());
        expect(out).toEqual({ f110: { from: 'a', to: 'b' } });
    });
});

describe('remapRichDoc', () => {
    it('traduce menciones, registros y archivos a cualquier profundidad', () => {
        const doc = {
            type: 'doc',
            content: [
                {
                    type: 'columns',
                    content: [
                        { type: 'mentionUser', attrs: { id: 30, label: 'Ana' } },
                        { type: 'mentionRecord', attrs: { id: 21 } },
                        { type: 'imageBlock', attrs: { fileId: 40, alt: 'logo' } },
                        { type: 'fileBlock', attrs: { fileId: 999 } },
                    ],
                },
            ],
        };
        const out = remapRichDoc(doc, maps()) as typeof doc;
        const nodes = out.content[0]!.content as Array<{ attrs: Record<string, unknown> }>;
        expect(nodes[0]!.attrs).toEqual({ id: 130, label: 'Ana' });
        expect(nodes[1]!.attrs).toEqual({ id: 121 });
        expect(nodes[2]!.attrs).toEqual({ fileId: 140, alt: 'logo' });
        // Un adjunto que no viajó queda en null: el bloque se degrada, no
        // apunta al archivo de otra empresa.
        expect(nodes[3]!.attrs).toEqual({ fileId: null });
    });
});

describe('remapListSettings', () => {
    it('traduce las CLAVES de permissions.users y emite token público nuevo', () => {
        const out = remapListSettings(
            {
                title_field_id: 10,
                permissions: {
                    agent: { view: 'own', fields_hidden: ['costo'] },
                    users: { '30': { view: 'all' }, '999': { view: 'all' } },
                },
                // El bloque público habla por SLUG salvo `view_id`.
                public: {
                    enabled: true,
                    token: 'token-del-origen',
                    visible_field_slugs: ['estado'],
                    view_id: 70,
                },
            },
            maps(),
            'token-nuevo',
        );
        expect(out.title_field_id).toBe(110);
        const permissions = out.permissions as Record<string, unknown>;
        // El acceso individual de alguien que no viajó se descarta: dejarlo
        // con el id viejo se lo daría a OTRA persona del servidor destino.
        expect(permissions.users).toEqual({ '130': { view: 'all' } });
        expect(permissions.agent).toEqual({ view: 'own', fields_hidden: ['costo'] });
        expect(out.public).toEqual({
            enabled: true,
            token: 'token-nuevo',
            visible_field_slugs: ['estado'],
            view_id: 170,
        });
    });

    it('la marca de una lista espejo (sitio o tienda) re-apunta sus columnas y su conexión', () => {
        const out = remapListSettings(
            {
                site_sync: { connection_id: 50, resource: 'post:propiedad', fields: { title: 10, 'acf:precio': 11, wp_id: 999 }, editable: ['title'], can_edit: ['title', 'acf:precio'] },
                store_sync: { connection_id: 50, role: 'products', fields: { name: 12 } },
            },
            maps(),
            null,
        );
        expect(out.site_sync).toEqual({ connection_id: 150, resource: 'post:propiedad', fields: { title: 110, 'acf:precio': 111 }, editable: ['title'], can_edit: ['title', 'acf:precio'] });
        expect((out.store_sync as { connection_id: number; fields: Record<string, number> }).fields).toEqual({ name: 112 });
        expect((out.store_sync as { connection_id: number }).connection_id).toBe(150);
    });

    it('v0.1.371 — las columnas de cobro, de suscripción y del registro de cobros apuntan a los campos nuevos', () => {
        const out = remapListSettings(
            {
                collections: { fields: { link: 10, status: 11, paid_at: null } },
                subscriptions: { fields: { status: 12, plan: 999 } },
                subscription_charges: { list_id: 2, fields: { record: 10, amount: 11, status: null }, dashboard_id: 77 },
            },
            maps(),
            null,
        );
        expect(out.collections).toEqual({ fields: { link: 110, status: 111, paid_at: null } });
        // Un campo que no viajó queda vacío: dejarlo apuntaría a la columna de otra empresa.
        expect(out.subscriptions).toEqual({ fields: { status: 112, plan: null } });
        expect(out.subscription_charges).toEqual({ list_id: 102, fields: { record: 110, amount: 111, status: null }, dashboard_id: null });
    });

    it('sin publicación no inventa el bloque público', () => {
        const out = remapListSettings({ title_field_id: 11 }, maps(), null);
        expect(out).toEqual({ title_field_id: 111 });
    });
});

describe('remapAutomation', () => {
    it('traduce ids en ramas anidadas y tira el token del webhook entrante', () => {
        const { triggerConfig, actions } = remapAutomation(
            { due_field: 'vence', field_filters: [{ field: 'estado', op: 'eq', value: 'x' }], webhook_token: 'viejo' },
            [
                { type: 'update_field', config: { values: { estado: 'pagada' } } },
                {
                    type: 'if_else',
                    config: {
                        then_actions: [{ type: 'create_record', config: { target_list_id: 2 } }],
                        else_actions: [{ type: 'call_webhook', config: { connection_id: 50 } }],
                    },
                },
            ],
            maps(),
        );
        expect(triggerConfig.webhook_token).toBeUndefined();
        // Las condiciones hablan por SLUG: sobreviven intactas.
        expect(triggerConfig.field_filters).toEqual([{ field: 'estado', op: 'eq', value: 'x' }]);
        const list = actions as Array<Record<string, Record<string, unknown>>>;
        expect(list[1]!.config!.then_actions).toEqual([
            { type: 'create_record', config: { target_list_id: 102 } },
        ]);
        expect(list[1]!.config!.else_actions).toEqual([
            { type: 'call_webhook', config: { connection_id: 150 } },
        ]);
    });
    it('v0.1.448 — «Pedir firma»: la plantilla es de documento, la conexión del código y las plantillas del disparador también viajan', () => {
        const m = maps();
        m.document.set(80, 180).set(81, 181);
        m.recordTemplate.set(80, 999);
        const { triggerConfig, actions } = remapAutomation(
            { signature_events: ['completed'], signature_template_ids: [80, 81, 7] },
            [
                { type: 'request_signature', config: { template_id: 80, verify: 'sms', verify_connection_id: 50, signers: [{ name: '{{nombre}}', email: '{{correo}}', phone: '{{celular}}' }] } },
                { type: 'create_record', config: { template_id: 80 } },
                { type: 'if_else', config: { then_actions: [{ type: 'request_signature', config: { template_id: 81, verify_connection_id: 9 } }] } },
            ],
            m,
        );
        // Lo que no viajó se descarta (no apunta a la plantilla de otra empresa).
        expect(triggerConfig.signature_template_ids).toEqual([180, 181]);
        const list = actions as Array<Record<string, Record<string, unknown>>>;
        expect(list[0]!.config).toMatchObject({ template_id: 180, verify_connection_id: 150 });
        // En «Crear un registro» `template_id` sigue siendo una plantilla de registro.
        expect(list[1]!.config!.template_id).toBe(999);
        const branch = (list[2]!.config!.then_actions as Array<Record<string, Record<string, unknown>>>)[0]!;
        expect(branch.config).toMatchObject({ template_id: 181, verify_connection_id: null });
    });
});

describe('v0.1.386 — origen y etiquetas de un formulario', () => {
    it('traduce las columnas y las personas o equipos de los valores fijos (y quita lo que no viajó)', () => {
        const m = maps();
        m.team.set(5, 105);
        const types = new Map<number, string>([
            [10, 'text'],
            [11, 'user'],
            [12, 'team'],
        ]);
        const out = remapFormConfig(
            {
                items: [],
                settings: {
                    record_values: {
                        form_name_field_id: 10,
                        fixed: [
                            { field_id: 10, value: 'Landing' },
                            { field_id: 11, value: 30 },
                            { field_id: 12, value: [5, 6] },
                        ],
                    },
                },
            },
            types,
            m,
        ) as { settings: { record_values: unknown } };
        expect(out.settings.record_values).toEqual({
            form_name_field_id: 110,
            fixed: [
                { field_id: 110, value: 'Landing' },
                { field_id: 111, value: 130 },
                { field_id: 112, value: [105] },
            ],
        });
        // Una persona que no viajó: el valor fijo se descarta (no se le asigna a OTRA).
        const gone = remapFormConfig({ settings: { record_values: { fixed: [{ field_id: 11, value: 99 }] } } }, types, m) as {
            settings: { record_values: { fixed: unknown[] } };
        };
        expect(gone.settings.record_values.fixed).toEqual([]);
    });
});

describe('remapWidgetConfig (v0.1.395)', () => {
    it('re-mapea el formulario, el campo de asignación y el usuario de cada persona que atiende', () => {
        const m = maps();
        m.form.set(70, 170);
        const out = remapWidgetConfig(
            {
                buttons: [
                    {
                        id: 'b1',
                        type: 'whatsapp',
                        capture_form_id: 70,
                        assign_field_id: 10,
                        advisors: [
                            { id: 'a1', name: 'Ana', phone: '+573001112233', user_id: 30 },
                            { id: 'a2', name: 'Luis', phone: '+573004445566', user_id: 99 },
                            { id: 'a3', name: 'Sin usuario', phone: '+573007778899', user_id: null },
                        ],
                    },
                    { id: 'b2', type: 'call', phone: '+573001112233' },
                ],
            },
            m,
        ) as { buttons: Array<{ capture_form_id?: number; assign_field_id?: number; advisors?: Array<{ user_id: number | null }> }> };
        expect(out.buttons[0]!.capture_form_id).toBe(170);
        expect(out.buttons[0]!.assign_field_id).toBe(110);
        // La que no viajó queda sin usuario (no se le asigna a OTRA persona).
        expect(out.buttons[0]!.advisors!.map((a) => a.user_id)).toEqual([130, null, null]);
        expect(out.buttons[1]).toEqual({ id: 'b2', type: 'call', phone: '+573001112233' });
    });
});

describe('v0.1.457 — condiciones de campos y sólo lectura por rol', () => {
    it('re-mapea «Mostrar sólo si…» y los campos de sólo lectura de rol, persona y equipo', () => {
        const m = maps();
        m.team.set(80, 180);
        const config = remapJson(
            {
                show_if: {
                    logic: 'or',
                    conditions: [
                        { field_id: 10, op: 'eq', value: 'empresa' },
                        { field_id: 99, op: 'is_not_null' },
                    ],
                },
            },
            m,
        ) as { show_if: { conditions: Array<{ field_id: number | null }> } };
        // Una regla de un campo que no viajó queda sin campo (no aplica): nunca con el id de otra empresa.
        expect(config.show_if.conditions.map((c) => c.field_id)).toEqual([110, null]);

        const settings = remapListSettings(
            {
                permissions: {
                    permissions: { agent: { view: 'all', create: true, edit: 'all', delete: 'none', fields_hidden: [], readonly_field_ids: [10, 99] } },
                    users: { '30': { view: 'all', create: false, edit: 'all', delete: 'none', fields_hidden: [], readonly_field_ids: [11] } },
                    teams: { '80': { view: 'all', create: false, edit: 'all', delete: 'none', fields_hidden: [], readonly_field_ids: [12] } },
                },
            },
            m,
            null,
        ) as {
            permissions: {
                permissions: Record<string, { readonly_field_ids: number[] }>;
                users: Record<string, { readonly_field_ids: number[] }>;
                teams: Record<string, { readonly_field_ids: number[] }>;
            };
        };
        expect(settings.permissions.permissions.agent!.readonly_field_ids).toEqual([110]);
        expect(settings.permissions.users['130']!.readonly_field_ids).toEqual([111]);
        expect(settings.permissions.teams['180']!.readonly_field_ids).toEqual([112]);
    });
});

describe('condiciones cuyo valor es una persona o un equipo', () => {
    // Personas: 30→130 y 31→131 viajan; 32 NO. Equipos: 80→180 viaja; 81 NO.
    function conditionMaps(): IdMaps {
        const m = maps();
        m.team.set(80, 180);
        m.field.set(13, 113).set(14, 114).set(15, 115).set(16, 116).set(17, 117);
        return m;
    }
    // Lista 1: responsable (Persona), equipo (Equipo), estado (selección),
    // modificado_por y la relación «proyectos» hacia la lista 2. Lista 2: dueno
    // (Persona), un «responsable» que ahí es TEXTO y una relación hacia la 1.
    const fieldRows = [
        { id: 10, listId: 1, slug: 'responsable', type: 'user' },
        { id: 11, listId: 1, slug: 'equipo', type: 'team' },
        { id: 12, listId: 1, slug: 'estado', type: 'select' },
        { id: 13, listId: 1, slug: 'modificado_por', type: 'updated_by' },
        { id: 14, listId: 1, slug: 'proyectos', type: 'relation', config: { target_list_id: 2 } },
        { id: 15, listId: 2, slug: 'dueno', type: 'user' },
        { id: 16, listId: 2, slug: 'responsable', type: 'text' },
        { id: 17, listId: 2, slug: 'cliente', type: 'relation', config: { target_list_id: 1 } },
    ];
    const index = buildConditionFieldIndex(fieldRows);
    const types = new Map(fieldRows.map((f) => [f.id, f.type]));

    it('traduce un valor suelto y una lista, quita lo que no viajó y conserva lo que no es un id', () => {
        const m = conditionMaps();
        expect(remapConditionValue(30, 'user', m)).toEqual({ value: 130 });
        expect(remapConditionValue('31', 'user', m)).toEqual({ value: '131' });
        expect(remapConditionValue([30, 32, '31'], 'user', m)).toEqual({ value: [130, '131'] });
        // Se queda sin valor: la condición se descarta (nunca con el id viejo).
        expect(remapConditionValue(32, 'user', m)).toBeNull();
        expect(remapConditionValue([32], 'created_by', m)).toBeNull();
        expect(remapConditionValue([81], 'team', m)).toBeNull();
        // El «Yo» de los equipos, el 0 de «Sistema», las variables y lo vacío no son ids.
        expect(remapConditionValue(['$my_teams', 81, 80], 'team', m)).toEqual({ value: ['$my_teams', 180] });
        expect(remapConditionValue('$my_teams', 'team', m)).toEqual({ value: '$my_teams' });
        expect(remapConditionValue(0, 'updated_by', m)).toEqual({ value: 0 });
        expect(remapConditionValue('{{responsable}}', 'user', m)).toEqual({ value: '{{responsable}}' });
        expect(remapConditionValue('', 'user', m)).toEqual({ value: '' });
        expect(remapConditionValue(null, 'user', m)).toEqual({ value: null });
        expect(remapConditionValue([], 'team', m)).toEqual({ value: [] });
        // Otro tipo de campo: el valor es dato, no se toca.
        expect(remapConditionValue(32, 'number', m)).toEqual({ value: 32 });
        expect(remapConditionValue('30', 'select', m)).toEqual({ value: '30' });
    });

    it('vista: filtro, su espejo y reglas de color; el grupo que queda vacío se va y la raíz se conserva', () => {
        const m = conditionMaps();
        const report: ConditionRemapReport = { dropped: 0 };
        const out = remapViewConfig(
            {
                filter_tree: {
                    type: 'group',
                    logic: 'and',
                    children: [
                        { type: 'condition', field_id: 10, op: 'eq', value: 30 },
                        { type: 'condition', field_id: 13, op: 'neq', value: 0 },
                        {
                            type: 'group',
                            logic: 'or',
                            children: [
                                { type: 'condition', field_id: 11, op: 'in', value: [80, 81] },
                                { type: 'condition', field_id: 10, op: 'eq', value: 32 },
                            ],
                        },
                        { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 10, op: 'eq', value: 32 }] },
                        { type: 'condition', field_id: 10, op: 'is_null' },
                        { type: 'condition', field_id: 12, op: 'eq', value: '32' },
                    ],
                },
                filters: [
                    { field_id: 10, op: 'eq', value: 30 },
                    { field_id: 10, op: 'eq', value: 32 },
                ],
                color_rules: [
                    { id: 'a', enabled: true, condition: { type: 'condition', field_id: 10, op: 'eq', value: 32 }, color: 'red', target: 'row' },
                    { id: 'b', enabled: true, condition: { type: 'condition', field_id: 11, op: 'eq', value: 80 }, color: 'green', target: 'row' },
                ],
            },
            types,
            m,
            report,
        );
        expect(out.filter_tree).toEqual({
            type: 'group',
            logic: 'and',
            children: [
                { type: 'condition', field_id: 110, op: 'eq', value: 130 },
                { type: 'condition', field_id: 113, op: 'neq', value: 0 },
                { type: 'group', logic: 'or', children: [{ type: 'condition', field_id: 111, op: 'in', value: [180] }] },
                { type: 'condition', field_id: 110, op: 'is_null' },
                { type: 'condition', field_id: 112, op: 'eq', value: '32' },
            ],
        });
        expect(out.filters).toEqual([{ field_id: 110, op: 'eq', value: 130 }]);
        expect(out.color_rules).toEqual([
            { id: 'b', enabled: true, condition: { type: 'condition', field_id: 111, op: 'eq', value: 180 }, color: 'green', target: 'row' },
        ]);
        // La del grupo OR, el grupo AND entero, la del espejo y la regla de color.
        expect(report.dropped).toBe(4);

        // Una raíz que se queda sin condiciones sigue siendo un filtro válido (vacío).
        const root = remapJson(
            remapIdConditions({ type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 10, op: 'eq', value: 32 }] }, types, m),
            m,
        );
        expect(root).toEqual({ type: 'group', logic: 'and', children: [] });
    });

    it('campo: «Mostrar sólo si…», «Obligatorio si…» y el filtro de un resumen', () => {
        const m = conditionMaps();
        const out = remapJson(
            remapIdConditions(
                {
                    show_if: { logic: 'and', conditions: [{ field_id: 10, op: 'eq', value: 32 }] },
                    validation: { required_if: { field_id: 11, op: 'eq', value: '80', message: 'Falta' } },
                    filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 15, op: 'in', value: [30, 31] }] },
                },
                types,
                m,
            ),
            m,
        );
        expect(out).toEqual({
            // Sin condiciones: el campo se muestra siempre.
            show_if: null,
            validation: { required_if: { field_id: 111, op: 'eq', value: '180', message: 'Falta' } },
            filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 115, op: 'in', value: [130, 131] }] },
        });
        const gone = remapIdConditions({ validation: { required_if: { field_id: 10, op: 'eq', value: '32', message: 'x' } } }, types, m);
        expect(gone).toEqual({ validation: { required_if: null } });
    });

    it('formulario: una pregunta sin condición se muestra siempre y un salto sin condición se quita', () => {
        const m = conditionMaps();
        const report: ConditionRemapReport = { dropped: 0 };
        const out = remapFormConfig(
            {
                items: [
                    { id: 'q1', type: 'field', field_id: 11, show_if: { field_id: 11, op: 'eq', value: 81 } },
                    { id: 'q2', type: 'field', field_id: 12, show_if: { match: 'any', rules: [{ field_id: 11, op: 'in', value: [80] }] } },
                ],
                settings: {
                    jumps: [
                        { id: 'jmp1', from: 'start', when: { match: 'all', rules: [{ field_id: 11, op: 'eq', value: 81 }] }, to: 'end' },
                        { id: 'jmp2', from: 'start', when: null, to: 'end' },
                        { id: 'jmp3', from: 'start', when: { field_id: 11, op: 'eq', value: 80 }, to: 'end' },
                    ],
                    endings: [{ id: 'end1', title: 'Hola', message: '', when: { field_id: 11, op: 'eq', value: 81 } }],
                },
            },
            types,
            m,
            report,
        ) as { items: Array<{ show_if: unknown }>; settings: { jumps: Array<{ id: string; when: unknown }>; endings: Array<{ when: unknown }> } };
        expect(out.items[0]!.show_if).toBeNull();
        expect(out.items[1]!.show_if).toEqual({ match: 'any', rules: [{ field_id: 111, op: 'in', value: [180] }] });
        // jmp1 perdió su condición: con `when: null` saltaría SIEMPRE, así que se quita.
        expect(out.settings.jumps.map((j) => j.id)).toEqual(['jmp2', 'jmp3']);
        expect(out.settings.jumps[1]!.when).toEqual({ field_id: 111, op: 'eq', value: 180 });
        // Una pantalla final sin condición sólo se usa desde un salto.
        expect(out.settings.endings[0]!.when).toBeNull();
        expect(report.dropped).toBe(3);
    });

    it('tablero y ficha: los filtros de cada widget y de los bloques del diseño', () => {
        const m = conditionMaps();
        const widgets = remapJson(
            remapIdConditions(
                [{ type: 'kpi', list_id: 1, config: { filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 11, op: 'in', value: ['$my_teams', 80] }] } } }],
                types,
                m,
            ),
            m,
        );
        expect(widgets).toEqual([
            { type: 'kpi', list_id: 101, config: { filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 111, op: 'in', value: ['$my_teams', 180] }] } } },
        ]);
        const settings = remapListSettings(
            { record_layout_v3: { blocks: [{ type: 'linked', filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 15, op: 'eq', value: 30 }] } }] } },
            m,
            null,
            { fieldTypeByOldId: types },
        ) as { record_layout_v3: { blocks: Array<{ filter_tree: unknown }> } };
        expect(settings.record_layout_v3.blocks[0]!.filter_tree).toEqual({
            type: 'group',
            logic: 'and',
            children: [{ type: 'condition', field_id: 115, op: 'eq', value: 130 }],
        });
    });

    it('automatización: condiciones por slug en el disparador, en «Si / sino» y dentro de «Repetir por cada vinculado»', () => {
        const m = conditionMaps();
        const report: AutomationRemapReport = { dropped: 0, lostTargets: 0 };
        const { triggerConfig, actions } = remapAutomation(
            {
                field: 'responsable',
                from_value: '30',
                to_value: '32',
                field_filters: [
                    { field: 'responsable', op: 'eq', value: 31 },
                    { field: 'equipo', op: 'in', value: [81] },
                    { field: 'estado', op: 'eq', value: '30' },
                ],
                records_filter: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 10, op: 'eq', value: 30 }] },
            },
            [
                {
                    type: 'if_else',
                    condition: [{ slug: 'before.responsable', op: 'eq', value: 30 }],
                    config: {
                        condition: [
                            { field: 'responsable', op: 'in', value: [30, 32] },
                            { field: 'responsable', op: 'eq', value: '{{asignado.id}}' },
                        ],
                        then_actions: [
                            {
                                type: 'if_else',
                                // Legacy plano `{slug: valor}`.
                                config: { condition: { responsable: 32, estado: 'abierto' }, then_actions: [], else_actions: [] },
                            },
                        ],
                        else_actions: [{ type: 'create_record', config: { target_list: 2, values: {} } }],
                    },
                },
                {
                    type: 'for_each_linked',
                    config: {
                        relation_field_id: 14,
                        filter_tree: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 15, op: 'eq', value: 31 }] },
                        actions: [
                            {
                                type: 'update_field',
                                // `item.responsable` es TEXTO en la lista 2 (no se toca);
                                // `responsable` sin prefijo es la Persona de la lista 1.
                                condition: [
                                    { field: 'item.dueno', op: 'eq', value: 30 },
                                    { field: 'item.responsable', op: 'eq', value: '30' },
                                    { field: 'responsable', op: 'eq', value: 31 },
                                ],
                                config: { field_id: 15, value: 'x' },
                            },
                        ],
                    },
                },
                {
                    type: 'stop_unless',
                    config: { condition: [{ field: 'equipo', op: 'eq', value: 80 }] },
                    on_error: { mode: 'steps', actions: [{ type: 'wait', config: { resume_condition: [{ field: 'responsable', op: 'eq', value: 32 }] } }] },
                },
                {
                    type: 'switch',
                    config: {
                        source_field_id: 10,
                        cases: [
                            { label: 'Ana', op: 'eq', value: 30, actions: [] },
                            { label: 'Ex', op: 'eq', value: 32, actions: [{ type: 'create_record', config: { target_list: 9, values: {} } }] },
                        ],
                        default_actions: [],
                    },
                },
                { type: 'find_records', config: { list_id: 2, conditions: [{ field: 'dueno', op: 'eq', value: 31 }, { field: 'responsable', op: 'eq', value: '31' }] } },
            ],
            m,
            { listId: 1, index, report },
        );
        expect(triggerConfig).toEqual({
            field: 'responsable',
            from_value: '130',
            to_value: null,
            field_filters: [
                { field: 'responsable', op: 'eq', value: 131 },
                { field: 'estado', op: 'eq', value: '30' },
            ],
            records_filter: { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 110, op: 'eq', value: 130 }] },
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- se navega el árbol de acciones en las aserciones
        type Step = { condition?: unknown; config: Record<string, any>; on_error?: { actions: Array<{ config: Record<string, unknown> }> } };
        const steps = actions as Step[];
        expect(steps[0]!.condition).toEqual([{ slug: 'before.responsable', op: 'eq', value: 130 }]);
        expect(steps[0]!.config.condition).toEqual([
            { field: 'responsable', op: 'in', value: [130] },
            { field: 'responsable', op: 'eq', value: '{{asignado.id}}' },
        ]);
        expect(steps[0]!.config.then_actions[0].config.condition).toEqual({ estado: 'abierto' });
        expect(steps[0]!.config.else_actions[0].config.target_list).toBe(102);
        expect(steps[1]!.config.filter_tree.children[0]).toEqual({ type: 'condition', field_id: 115, op: 'eq', value: 131 });
        expect(steps[1]!.config.actions[0].condition).toEqual([
            { field: 'item.dueno', op: 'eq', value: 130 },
            { field: 'item.responsable', op: 'eq', value: '30' },
            { field: 'responsable', op: 'eq', value: 131 },
        ]);
        expect(steps[2]!.config.condition).toEqual([{ field: 'equipo', op: 'eq', value: 180 }]);
        expect(steps[2]!.on_error!.actions[0]!.config.resume_condition).toEqual([]);
        // La rama que nombraba a quien no viajó conserva sus pasos, sin valor
        // (así no se puede activar hasta elegir a otra persona).
        expect(steps[3]!.config.cases.map((c: { value: unknown }) => c.value)).toEqual([130, null]);
        expect(steps[3]!.config.cases[1].actions).toHaveLength(1);
        expect(steps[4]!.config.list_id).toBe(102);
        expect(steps[4]!.config.conditions).toEqual([
            { field: 'dueno', op: 'eq', value: 131 },
            { field: 'responsable', op: 'eq', value: '31' },
        ]);
        // El «a» del disparador, el equipo del disparador, el legacy, la espera
        // y la rama del «Según el valor de…» (el 32 del «in» sólo achica la lista).
        expect(report.dropped).toBe(5);
        // «Crear un registro» con una lista destino que no viajó.
        expect(report.lostTargets).toBe(1);
    });

    it('automatización: «Repetir por cada vinculado» por una relación que vive en la OTRA lista', () => {
        const m = conditionMaps();
        const { actions } = remapAutomation(
            {},
            [
                {
                    type: 'for_each_linked',
                    config: { relation_field_id: 17, actions: [{ type: 'update_field', condition: [{ field: 'item.dueno', op: 'eq', value: 30 }], config: {} }] },
                },
            ],
            m,
            { listId: 1, index },
        );
        type Each = { config: { actions: Array<{ condition: unknown }> } };
        expect((actions as Each[])[0]!.config.actions[0]!.condition).toEqual([{ field: 'item.dueno', op: 'eq', value: 130 }]);
    });

    it('sin contexto de condiciones, `remapAutomation` hace lo de siempre (y `target_list` igual se traduce)', () => {
        const m = conditionMaps();
        const { triggerConfig, actions } = remapAutomation(
            { field_filters: [{ field: 'responsable', op: 'eq', value: 30 }] },
            [{ type: 'create_record', config: { target_list: '1', values: {} } }],
            m,
        );
        expect(triggerConfig.field_filters).toEqual([{ field: 'responsable', op: 'eq', value: 30 }]);
        expect((actions as Array<{ config: { target_list: unknown } }>)[0]!.config.target_list).toBe('101');
    });
});

/** v0.1.528 — favoritos, menús y «Más usadas» guardan listas, tableros y vistas por id. */
describe('remapNavSettings', () => {
    it('re-apunta lo que viajó, suelta lo que no y no toca lo demás', () => {
        const entry = { s: 2, t: 1, d: 2, ld: '2026-12-01' };
        const out = remapNavSettings(
            {
                favorites: { lists: [2, 1, 99], dashboards: [7, 8], views: [70, 71] },
                mobile_nav: { items: ['lists', 'list:2', 'dashboard:7', 'list:99'], labels: true },
                side_nav: {
                    order: ['learn', 'list:1', 'link:ab12', 'dashboard:8'],
                    added: ['list:1', 'link:ab12'],
                    hidden: ['mywork'],
                    links: [
                        { id: 'ab12', label: 'Vista', url: '/lists/ventas/records?view=70', icon: null },
                        { id: 'cd34', label: 'Tablero', url: '/dashboards/7', icon: null },
                        { id: 'ef56', label: 'Afuera', url: 'https://ejemplo.test/dashboards/7?view=70', icon: null },
                    ],
                    labels: null,
                    start: 'dashboard:7',
                },
                most_used: { enabled: true, items: { 'l:1': entry, 'd:7': entry, 'l:99': entry } },
                layout_hints: { dismissed_lists: [1, 99] },
                guides: { completed: ['welcome'] },
            },
            maps(),
            new Map([[7, 107]]),
        );
        expect(out.favorites).toEqual({ lists: [102, 101], dashboards: [107], views: [170] });
        expect(out.mobile_nav).toEqual({ items: ['lists', 'list:102', 'dashboard:107'], labels: true });
        expect(out.side_nav).toMatchObject({ order: ['learn', 'list:101', 'link:ab12'], added: ['list:101', 'link:ab12'], hidden: ['mywork'], start: 'dashboard:107' });
        expect((out.side_nav as { links: Array<{ url: string }> }).links.map((l) => l.url)).toEqual([
            '/lists/ventas/records?view=170',
            '/dashboards/107',
            'https://ejemplo.test/dashboards/7?view=70',
        ]);
        expect(out.most_used).toEqual({ enabled: true, items: { 'l:101': entry, 'd:107': entry } });
        expect(out.layout_hints).toEqual({ dismissed_lists: [101] });
        expect(out.guides).toEqual({ completed: ['welcome'] });
        expect(remapNavSettings({ tz: 'x' }, maps(), new Map())).toEqual({ tz: 'x' });
    });
});
