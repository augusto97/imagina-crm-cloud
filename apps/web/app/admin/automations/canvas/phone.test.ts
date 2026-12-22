import { describe, expect, it } from 'vitest';

import type { ActionSpec } from '@/types/automation';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';

import { insertAt, removeAt, updateNode } from '../actionsTree';
import { branchesAlong, followOpen, placeText, stepNumber, takenBranches, visibleBranch } from './phone';
import type { StepMark } from './pieces';
import { branchesOf, type PreviewContext } from './stepPreview';

const mail = (subject: string): ActionSpec => ({ type: 'send_email', config: { subject } });
const wait: ActionSpec = { type: 'wait', config: { mode: 'duration', amount: 2, unit: 'days' } };
const decide = (then_actions: ActionSpec[], else_actions: ActionSpec[]): ActionSpec => ({ type: 'if_else', config: { condition: [], then_actions, else_actions } });
const byValue = (cases: ActionSpec[][], default_actions: ActionSpec[]): ActionSpec => ({
    type: 'switch',
    config: { source: { kind: 'field', field_id: 3 }, cases: cases.map((actions, i) => ({ label: `Caso ${i + 1}`, op: 'eq', value: String(i), actions })), default_actions },
});
const ok: StepMark = { status: 'ok', text: 'Listo' };
const idle: StepMark = { status: 'idle', text: '' };
const ctx: PreviewContext = { fields: [] as FieldEntity[], lists: [] as ListSummary[] };

// 0 correo · 1 decide → No: [espera, según el valor → Caso 2: correo]
const inner = byValue([[mail('a')], [mail('b')]], []);
const flow = [mail('inicio'), decide([mail('sí')], [wait, inner]), mail('fin')];

describe('qué camino se ve en el celular', () => {
    it('abre los caminos que llevan a un paso', () => {
        expect(branchesAlong('1.else.1.case1.0')).toEqual({ '1': 'else', '1.else.1': 'case1' });
        expect(branchesAlong('2')).toEqual({});
        expect(branchesAlong('trigger')).toEqual({});
        expect(branchesAlong(null)).toEqual({});
    });
    it('si el camino elegido ya no existe, muestra el primero', () => {
        const branches = branchesOf(inner, []);
        expect(visibleBranch(branches, 'case1')?.key).toBe('case1');
        expect(visibleBranch(branches, 'case7')?.key).toBe('case0');
        expect(visibleBranch(branches, undefined)?.key).toBe('case0');
        expect(visibleBranch([], 'then')).toBeUndefined();
    });
    it('con marcas, el camino por el que se pasó', () => {
        const marks = { trigger: ok, '0': ok, '1': ok, '1.then.0': idle, '1.else.0': ok, '1.else.1': ok, '1.else.1.case1.0': ok };
        expect(takenBranches(flow, marks, null)).toEqual({ '1': 'else', '1.else.1': 'case1' });
        expect(takenBranches(flow, null, null)).toEqual({});
        // Todavía no llegó: nada que abrir.
        expect(takenBranches(flow, { trigger: ok, '0': ok }, null)).toEqual({});
    });
    it('durante la prueba sigue al paso que se está recorriendo', () => {
        expect(takenBranches(flow, { trigger: ok, '1': ok }, '1.else.0')).toEqual({ '1': 'else' });
        // En una repetición se pasa por los dos: manda el de ahora.
        expect(takenBranches(flow, { '1': ok, '1.then.0': ok }, '1.else.0')).toEqual({ '1': 'else' });
    });
    it('un camino vacío no deja pasos: lo dice el que decide', () => {
        const oneEmpty = [decide([mail('sí')], [])];
        expect(takenBranches(oneEmpty, { trigger: ok, '0': { ...ok, branch: 'else' } }, null)).toEqual({ '0': 'else' });
        expect(takenBranches(oneEmpty, { trigger: ok, '0': { status: 'skip', text: '' } }, null)).toEqual({});
        // Con dos vacíos no se sabe por cuál fue.
        expect(takenBranches([decide([], [])], { '0': ok }, null)).toEqual({});
    });
});

describe('los caminos abiertos siguen a su paso', () => {
    const open = { '1': 'else', '1.else.1': 'case1' } as const;
    it('al agregar o quitar un paso antes', () => {
        expect(followOpen(flow, insertAt(flow, [], 0, wait), open)).toEqual({ '2': 'else', '2.else.1': 'case1' });
        expect(followOpen(flow, removeAt(flow, [0]), open)).toEqual({ '0': 'else', '0.else.1': 'case1' });
    });
    it('al cambiar algo adentro', () => {
        const next = insertAt(flow, [1, 'else'], 0, mail('nuevo'));
        expect(followOpen(flow, next, open)).toEqual({ '1': 'else', '1.else.2': 'case1' });
        const edited = updateNode(flow, [1], { ...flow[1]!, note: { text: 'ojo' } });
        expect(followOpen(flow, edited, open)).toEqual(open);
    });
    it('al quitar el paso no se los hereda el que ocupa su lugar', () => {
        const two = [decide([], []), decide([mail('x')], [])];
        expect(followOpen(two, removeAt(two, [0]), { '0': 'else', '1': 'then' })).toEqual({ '0': 'then' });
        expect(followOpen(two, removeAt(two, [0]), { '0': 'else' })).toEqual({});
    });
    it('sin cambios devuelve lo mismo', () => {
        expect(followOpen(flow, flow, open)).toBe(open);
    });
});

describe('textos', () => {
    it('el número de un paso', () => {
        expect(stepNumber([1, 'else', 0])).toBe('Paso 2.1');
        expect(stepNumber(null)).toBe('Inicio');
    });
    it('dónde queda el paso nuevo', () => {
        expect(placeText(flow, [], 0, ctx)).toBe('Apenas empieza');
        expect(placeText(flow, [], 1, ctx)).toBe('Después de «Enviar un correo»');
        expect(placeText(flow, [1, 'then'], 0, ctx)).toBe('Al principio de «Sí»');
        expect(placeText(flow, [1, 'else', 1, 'case1'], 0, ctx)).toBe('Al principio de «Caso 2»');
        expect(placeText(flow, [1, 'else'], 1, ctx)).toBe('Después de «Esperar»');
    });
});
