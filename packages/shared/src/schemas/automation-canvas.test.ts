import { describe, expect, it } from 'vitest';
import { ACTION_NOTE_MAX, actionSpecSchema, automationConfigIssues, createAutomationSchema } from './automation';
import { remapAutomationSlugs } from './templates';
import { flowShape } from './automation-flow';

describe('v0.1.522 — pasos apagados y notas del lienzo', () => {
    it('el paso conserva `disabled` y su nota al validarse, también adentro de una rama', () => {
        const input = {
            name: 'x',
            trigger_type: 'record_created',
            actions: [
                { type: 'send_email', config: { to: 'a@b.co' }, disabled: true, note: { text: 'Falta el texto final', by: 'Laura' } },
                { type: 'if_else', config: { condition: [], then_actions: [{ type: 'update_field', config: {}, disabled: true }], else_actions: [] } },
            ],
        };
        const out = createAutomationSchema.parse(input);
        expect(out.actions[0]).toMatchObject({ disabled: true, note: { text: 'Falta el texto final', by: 'Laura' } });
        expect((out.actions[1]!.config as { then_actions: unknown[] }).then_actions[0]).toMatchObject({ disabled: true });
    });

    it('la nota tiene un tope', () => {
        expect(actionSpecSchema.safeParse({ type: 'wait', note: { text: 'a'.repeat(ACTION_NOTE_MAX) } }).success).toBe(true);
        expect(actionSpecSchema.safeParse({ type: 'wait', note: { text: 'a'.repeat(ACTION_NOTE_MAX + 1) } }).success).toBe(false);
    });

    it('un paso apagado puede quedar a medias; encendido, no', () => {
        const step = { type: 'send_email', config: {} };
        expect(automationConfigIssues({ trigger_type: 'record_created', actions: [step] })).toHaveLength(1);
        expect(automationConfigIssues({ trigger_type: 'record_created', actions: [{ ...step, disabled: true }] })).toHaveLength(0);
        // Apagar una condición apaga lo que tiene adentro.
        const branch = { type: 'if_else', config: { condition: [{ field: 'a', op: 'eq', value: 1 }], then_actions: [step], else_actions: [] } };
        expect(automationConfigIssues({ trigger_type: 'record_created', actions: [branch] })).toHaveLength(1);
        expect(automationConfigIssues({ trigger_type: 'record_created', actions: [{ ...branch, disabled: true }] })).toHaveLength(0);
    });

    it('la nota y el apagado sobreviven a traducir los campos de una plantilla', () => {
        const out = remapAutomationSlugs(
            { trigger_config: {}, actions: [{ type: 'update_field', config: { values: { estado: '1' } }, disabled: true, note: { text: 'hola' } }] },
            { estado: 'fase' },
        );
        expect(out.actions[0]).toMatchObject({ disabled: true, note: { text: 'hola' } });
    });
});

describe('v0.1.522 — la forma de un flujo', () => {
    const base = [
        { type: 'send_email', config: { to: 'a' } },
        { type: 'if_else', config: { then_actions: [{ type: 'wait', config: {} }], else_actions: [] } },
    ];

    it('no cambia al editar un texto, apagar un paso o ponerle una nota', () => {
        const edited = [{ ...base[0], config: { to: 'otro' }, disabled: true, note: { text: 'x' } }, base[1]];
        expect(flowShape(edited)).toBe(flowShape(base));
    });

    it('cambia al agregar, mover o quitar un paso', () => {
        expect(flowShape([base[1], base[0]])).not.toBe(flowShape(base));
        expect(flowShape(base.slice(0, 1))).not.toBe(flowShape(base));
        expect(flowShape([base[0], { type: 'if_else', config: { then_actions: [], else_actions: [{ type: 'wait', config: {} }] } }])).not.toBe(flowShape(base));
    });

    it('en «Según el valor de…», reordenar las ramas la cambia', () => {
        const sw = (values: string[]) => [{ type: 'switch', config: { cases: values.map((value) => ({ op: 'eq', value, actions: [{ type: 'wait', config: {} }] })) } }];
        expect(flowShape(sw(['a', 'b']))).not.toBe(flowShape(sw(['b', 'a'])));
        expect(flowShape(sw(['a', 'b']))).toBe(flowShape(sw(['a', 'b'])));
    });

    it('incluye los pasos de «Si falla»', () => {
        expect(flowShape([{ type: 'call_webhook', config: {}, on_error: { mode: 'steps', actions: [{ type: 'send_email', config: {} }] } }])).toBe('0:call_webhook|0.fail.0:send_email');
    });

    it('lo que no es un flujo no tiene forma', () => {
        expect(flowShape(null)).toBe('');
        expect(flowShape('x')).toBe('');
    });
});
