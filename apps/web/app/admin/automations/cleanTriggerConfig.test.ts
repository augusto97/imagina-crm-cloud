import { describe, expect, it } from 'vitest';

import type { AutomationEntity } from '@/types/automation';

import { cleanTriggerConfig, fromAutomation } from './config-editors';

describe('cleanTriggerConfig — webhook entrante (v0.1.399)', () => {
    it('conserva el modo, la búsqueda y la clave del registro al guardar', () => {
        const out = cleanTriggerConfig({
            webhook_token: 'tok',
            record_mode: 'upsert',
            match: { by: 'field', field: 'telefono' },
            match_key: 'cliente.telefono',
            apply_payload_fields: true,
            basura: 1,
        });
        expect(out).toEqual({
            webhook_token: 'tok',
            record_mode: 'upsert',
            match: { by: 'field', field: 'telefono' },
            match_key: 'cliente.telefono',
            apply_payload_fields: true,
        });
    });

    it('«Crear uno nuevo» guarda sólo el modo; «Nada» no deja claves', () => {
        expect(cleanTriggerConfig({ record_mode: 'create', match: { by: 'record_id' }, match_key: 'x' })).toEqual({ record_mode: 'create' });
        expect(cleanTriggerConfig({ webhook_token: 't', record_mode: 'none', match_key: 'x' })).toEqual({ webhook_token: 't' });
    });
});

describe('cleanTriggerConfig — WhatsApp (v0.1.402)', () => {
    it('conserva el número del disparador (antes se perdía al guardar)', () => {
        expect(cleanTriggerConfig({ connection_id: 7 })).toEqual({ connection_id: 7 });
        expect(cleanTriggerConfig({ connection_id: 0 })).toEqual({});
    });

    it('conserva el evento de Whats, sus sub-opciones, el teléfono y qué hacer si no está', () => {
        const out = cleanTriggerConfig({
            whats_event: 'message_status',
            statuses: ['read', 'failed'],
            conversation_events: [],
            phone_field_id: 12,
            if_missing: 'skip',
            connection_id: 3,
            otra: true,
        });
        expect(out).toEqual({ whats_event: 'message_status', statuses: ['read', 'failed'], phone_field_id: 12, if_missing: 'skip', connection_id: 3 });
    });
});

describe('cleanTriggerConfig — comentarios (v0.1.444)', () => {
    it('conserva quién, qué tipo, hilos y palabras; «cualquiera» no deja claves', () => {
        expect(
            cleanTriggerConfig({ comment_from: 'client', comment_visibility: 'any', comment_replies: 'top', comment_contains: '  factura, urgente ' }),
        ).toEqual({ comment_from: 'client', comment_replies: 'top', comment_contains: 'factura, urgente' });
        expect(cleanTriggerConfig({ comment_from: 'any', comment_contains: '   ' })).toEqual({});
    });
});

describe('cleanTriggerConfig — firmas (v0.1.447)', () => {
    it('conserva qué eventos y qué plantillas; vacíos no dejan claves', () => {
        expect(cleanTriggerConfig({ signature_events: ['completed'], signature_template_ids: [4], otra: 1 })).toEqual({
            signature_events: ['completed'],
            signature_template_ids: [4],
        });
        expect(cleanTriggerConfig({ signature_events: [], signature_template_ids: [] })).toEqual({});
    });
});

describe('cleanTriggerConfig — condición y archivos (v0.1.455)', () => {
    it('conserva el árbol, «al crear» apagado, el campo y el tipo; lo de fábrica no deja claves', () => {
        const tree = { type: 'group', logic: 'and', children: [{ type: 'condition', field_id: 4, op: 'eq', value: 'x' }] };
        expect(cleanTriggerConfig({ match_filter: tree, match_on_create: false, file_field_id: 9, file_kind: 'pdf', otra: 1 })).toEqual({
            match_filter: tree,
            match_on_create: false,
            file_field_id: 9,
            file_kind: 'pdf',
        });
        expect(cleanTriggerConfig({ match_filter: [], match_on_create: true, file_field_id: 0, file_kind: 'any' })).toEqual({});
    });
});

describe('fromAutomation — reabrir el editor (v0.1.460)', () => {
    it('conserva «Si este paso falla» y la condición de cada paso', () => {
        const onError = { mode: 'steps', actions: [{ type: 'update_field', config: { values: { nota: '{{error.paso}}' } } }], after_steps: 'continue' };
        const state = fromAutomation({
            id: 1,
            list_id: 2,
            name: 'Ramas',
            description: null,
            trigger_type: 'record_created',
            trigger_config: {},
            actions: [
                { type: 'call_webhook', config: { url: 'https://a.example' }, on_error: onError },
                { type: 'switch', config: { source_field_id: 5, cases: [{ op: 'eq', value: 'a', actions: [] }] }, condition: [{ field: 'x', op: 'eq', value: 1 }] },
            ],
            is_active: true,
        } as unknown as AutomationEntity);
        expect(state.actions[0]!.on_error).toEqual(onError);
        expect(state.actions[1]!.on_error).toBeUndefined();
        expect(state.actions[1]!.condition).toEqual([{ field: 'x', op: 'eq', value: 1 }]);
    });

    it('conserva la nota y el paso apagado (v0.1.522): sin esto, guardar los borraba y el paso volvía a correr', () => {
        const actions = [{ type: 'send_email', config: { to: 'a@b.co' }, disabled: true, note: { text: 'Pedido de ventas', by: 'Laura' } }];
        const state = fromAutomation({ id: 1, list_id: 2, name: 'x', description: null, trigger_type: 'record_created', trigger_config: {}, actions, is_active: true } as unknown as AutomationEntity);
        expect(state.actions).toEqual(actions);
    });
});
