import { describe, expect, it } from 'vitest';

import type { ActionSpec } from '@/types/automation';

import { buildLayout, FLOW_VIEWS, type FlowLayout } from './layout';
import { litBy } from './lit';
import type { StepMark } from './pieces';

const ok = (branch?: string): StepMark => ({ status: 'ok', text: '', ...(branch ? { branch } : {}) });
const comment: ActionSpec = { type: 'add_comment', config: { body: 'x' } };

/** Decidir (Sí: un paso · No: vacío) → un paso con «Si falla». */
const actions: ActionSpec[] = [
    comment,
    { type: 'if_else', config: { condition: [], then_actions: [comment], else_actions: [] } },
    { ...comment, on_error: { mode: 'steps', actions: [comment] } },
];
const layoutOf = (view: (typeof FLOW_VIEWS)[number], list: ActionSpec[] = actions): FlowLayout =>
    buildLayout(view, { actions: list, fields: [], heightOf: () => 120, toneOf: () => 'green', noteHeightOf: () => 0, hintAt: null });

/** Las conexiones encendidas, dichas por lo que unen. */
const lit = (l: FlowLayout, marks: Record<string, StepMark>): string[] =>
    l.wires.filter(litBy(l, marks).wire).map((w) => (w.via ? `${w.via}→${w.ends[1] ?? 'fin'}` : `${w.ends[0]}→${w.ends[1] ?? w.count?.branch ?? w.to}`)).sort();

describe('litBy — sólo se enciende lo que se recorrió', () => {
    for (const view of FLOW_VIEWS) {
        it(`${view}: el camino que no se tomó queda apagado aunque se junte después`, () => {
            const l = layoutOf(view);
            const then = lit(l, { trigger: ok(), '0': ok(), '1': ok('then'), '1.then.0': ok(), '2': ok() });
            expect(then).toContain('1.then→2');
            expect(then).toContain('1→1.then.0');
            expect(then.some((k) => k.includes('else'))).toBe(false);
            expect(then).not.toContain('2→fail');

            // «No» está vacío: se enciende igual, y «Sí» no.
            const other = lit(l, { trigger: ok(), '0': ok(), '1': ok('else'), '2': ok() });
            expect(other).toContain('1.else→2');
            expect(other.some((k) => k.includes('then'))).toBe(false);
        });

        it(`${view}: mientras no llega al paso siguiente, la conexión espera`, () => {
            const l = layoutOf(view);
            expect(lit(l, { trigger: ok(), '0': ok(), '1': ok('then') }).some((k) => k.startsWith('1.then→2'))).toBe(false);
            expect(lit(l, { trigger: ok() })).toEqual([]);
        });

        it(`${view}: «Si falla» se enciende sólo si siguió por ahí`, () => {
            const l = layoutOf(view);
            const marks = { trigger: ok(), '0': ok(), '1': ok('else'), '2': { status: 'bad', text: '', branch: 'fail' } as StepMark, '2.fail.0': ok() };
            expect(l.wires.some((w) => (w.to === 'fail' || w.count?.branch === '2.fail') && litBy(l, marks).wire(w))).toBe(true);
        });
    }
});
