import { automationConfigIssues } from '@imagina-base/shared';
import { describe, expect, it } from 'vitest';

import type { FieldEntity } from '@/types/field';

import { describeIssue, issueStepKey, issuesByStep } from './issues';
import { suggestNext } from './suggest';

describe('lo que falta, en su paso', () => {
    it.each([
        ['trigger_config.field', 'trigger'],
        ['actions.0.config.to', '0'],
        ['actions.2.config.then_actions.0.config.to', '2.then.0'],
        ['actions.2.config.else_actions.1.config.cases.3.actions.0.config.x', '2.else.1.case3.0'],
        ['actions.1.config.default_actions.0', '1.default.0'],
        ['actions.1.config.actions.2.on_error.actions.0.config.title', '1.each.2.fail.0'],
        ['actions.4.config.cases.0.value', '4'],
    ])('%s → %s', (path, key) => expect(issueStepKey(path)).toBe(key));

    it('agrupa y explica dónde está', () => {
        const list = [
            { path: 'actions.0.config.to', message: 'Elige a quién.' },
            { path: 'actions.0.config.subject', message: 'Escribe el asunto.' },
            { path: 'actions.1.config.then_actions.0.config.to', message: 'Elige a quién.' },
        ];
        expect(issuesByStep(list)).toEqual({ '0': ['Elige a quién.', 'Escribe el asunto.'], '1.then.0': ['Elige a quién.'] });
        expect(describeIssue(list[2]!)).toBe('Paso 2 › camino «Sí», paso 1: Elige a quién.');
    });
});

describe('la sugerencia del paso que sigue', () => {
    const f = (id: number, slug: string, label: string, type: string, extra: object = {}): FieldEntity => ({ id, slug, label, type, config: {}, ...extra }) as unknown as FieldEntity;
    const fields = [
        f(1, 'nombre', 'Nombre', 'text', { is_primary: true }),
        f(2, 'correo', 'Correo', 'email'),
        f(3, 'responsable', 'Responsable', 'user'),
        f(4, 'estado', 'Estado', 'select', { config: { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } }),
    ];
    it('sale de lo último que hace el flujo, y lo que agrega ya puede correr', () => {
        const after = suggestNext([{ type: 'send_email', config: {} }], 'record_created', fields)!;
        expect(after.steps.map((s) => s.type)).toEqual(['wait', 'notify_in_app']);
        const thanks = suggestNext([], 'form_submitted', fields)!;
        for (const s of [after, thanks]) expect(automationConfigIssues({ trigger_type: 'record_created', trigger_config: {}, actions: s.steps })).toEqual([]);
        expect(suggestNext([{ type: 'wait', config: {} }], 'record_created', fields)!.steps[0]!.type).toBe('if_else');
    });
    it('no propone lo que la lista no puede hacer', () => {
        expect(suggestNext([{ type: 'send_email', config: {} }], 'record_created', [fields[0]!])).toBeNull();
        expect(suggestNext([], 'scheduled', fields)).toBeNull();
        expect(suggestNext([{ type: 'if_else', config: {} }], 'record_created', fields)).toBeNull();
    });
});
