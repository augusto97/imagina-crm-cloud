import { describe, expect, it } from 'vitest';

import type { ActionSpec } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { pathKey } from '../actionsTree';
import { buildLayout, fitCamera, FLOW_VIEWS, MOMENT_W, nearestSlot, NOTE_W, reveal, slotsOf, TRIGGER_KEY, zoomAt, type FlowLayout, type FlowView, type LayoutInput } from './layout';
import { cardHeight, noteHeight, stepPreview, toneOf } from './stepPreview';

const fields = [{ id: 1, slug: 'estado', label: 'Estado', type: 'select', config: { options: [{ value: 'a', label: 'A' }] } }] as unknown as FieldEntity[];
const email = (extra: Partial<ActionSpec> = {}): ActionSpec => ({ type: 'send_email', config: { to: '{{correo}}', subject: 'Hola', body: 'Texto' }, ...extra });
const wait = (n = 2): ActionSpec => ({ type: 'wait', config: { mode: 'duration', amount: n, unit: 'days' } });
const branch = (yes: ActionSpec[], no: ActionSpec[]): ActionSpec => ({ type: 'if_else', config: { condition: [{ slug: 'estado', op: 'eq', value: 'a' }], then_actions: yes, else_actions: no } });
const loop = (steps: ActionSpec[]): ActionSpec => ({ type: 'for_each_linked', config: { relation_field_id: 9, actions: steps } });
const sw = (...cases: ActionSpec[][]): ActionSpec => ({
    type: 'switch',
    config: { source_field_id: 1, cases: cases.map((actions, i) => ({ op: 'eq', value: `v${i}`, label: `Caso ${i}`, actions })), default_actions: [] },
});
const failing = (steps: ActionSpec[]): ActionSpec => email({ on_error: { mode: 'steps', actions: steps } });

function input(actions: ActionSpec[], hintAt: LayoutInput['hintAt'] = null): LayoutInput {
    const ctx = { fields, lists: [], now: new Date('2026-06-10T15:00:00Z'), timeZone: 'America/Bogota' };
    return { actions, fields, toneOf, heightOf: (s) => (s ? cardHeight(stepPreview(s, ctx), false) : 107), noteHeightOf: (s) => noteHeight(s.note), hintAt };
}

interface Box {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

/** Todo lo que ocupa lugar: pasos (con su nombre, en el mapa), botones, notas y la sugerencia. */
function solids(l: FlowLayout): Box[] {
    return [
        ...l.nodes.map((n) => ({ id: `n:${n.key}`, x: n.x, y: n.y, w: n.w, h: n.h + (l.view === 'map' ? 66 : 0) })),
        ...l.adds.map((a) => ({ id: a.key, x: a.x, y: a.y, w: a.w, h: a.h })),
        ...l.notes.map((n) => ({ id: `note:${n.key}`, x: n.x, y: n.y, w: NOTE_W, h: n.h })),
        ...(l.hint ? [{ id: 'hint', ...l.hint }] : []),
    ];
}

function overlaps(l: FlowLayout): string[] {
    const s = solids(l);
    const out: string[] = [];
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (hit(s[i]!, s[j]!)) out.push(`${s[i]!.id} × ${s[j]!.id}`);
    return out;
}

/** Un «+» que quedara debajo de una tarjeta no se podría tocar. */
function hiddenPluses(l: FlowLayout): string[] {
    const s = solids(l).filter((x) => !x.id.startsWith('note:'));
    return l.pluses.filter((p) => s.some((b) => hit({ id: '', x: p.x - 12, y: p.y - 12, w: 24, h: 24 }, b))).map((p) => p.key);
}

function mulberry(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function randomFlow(rnd: () => number, depth = 0): ActionSpec[] {
    const n = Math.floor(rnd() * (depth === 0 ? 5 : 3));
    return Array.from({ length: n }, () => {
        const r = rnd();
        let s: ActionSpec;
        if (depth < 3 && r < 0.18) s = branch(randomFlow(rnd, depth + 1), randomFlow(rnd, depth + 1));
        else if (depth < 3 && r < 0.28) s = sw(...Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => randomFlow(rnd, depth + 1)));
        else if (depth < 3 && r < 0.38) s = loop(randomFlow(rnd, depth + 1));
        else if (depth < 3 && r < 0.48) s = failing(randomFlow(rnd, depth + 1));
        else if (r < 0.68) s = wait(1 + Math.floor(rnd() * 5));
        else s = email();
        return rnd() < 0.2 ? { ...s, note: { text: 'Una nota del equipo que ocupa varios renglones para probar.', by: 'Ana' } } : s;
    });
}
function countSteps(actions: ActionSpec[]): number {
    return buildLayout('cards', input(actions)).nodes.length;
}

const SAMPLES: Array<[string, ActionSpec[]]> = [
    ['vacío', []],
    ['un paso', [email()]],
    ['si/sino con algo después', [branch([email(), email()], []), email()]],
    ['varios casos', [email(), sw([email()], [email(), email()], []), wait(), email()]],
    ['repetición con si/sino adentro', [loop([branch([email()], [email()]), email()]), email()]],
    ['si falla', [failing([email(), email()]), email()]],
    ['notas', [email({ note: { text: 'Pedido de ventas: no cambiar el asunto sin avisar', by: 'Ana' } }), branch([email({ note: { text: 'Otra' } })], [])]],
    ['esperas', [email(), wait(), branch([email()], []), wait(3), wait(1), email()]],
];

describe('lienzo: las tres vistas', () => {
    for (const view of FLOW_VIEWS) {
        it.each(SAMPLES)(`${view}: nada se encima — %s`, (_name, actions) => {
            const l = buildLayout(view, input(actions));
            expect(overlaps(l)).toEqual([]);
            expect(hiddenPluses(l)).toEqual([]);
        });

        it(`${view}: nada se encima en 150 flujos al azar, y están todos los pasos`, () => {
            const rnd = mulberry(20261222);
            for (let i = 0; i < 150; i++) {
                const actions = randomFlow(rnd);
                const l = buildLayout(view, input(actions, rnd() < 0.3 ? [] : null));
                expect({ i, overlaps: overlaps(l), hidden: hiddenPluses(l) }).toEqual({ i, overlaps: [], hidden: [] });
                expect(l.nodes.length).toBe(countSteps(actions));
                expect(new Set(l.wires.map((w) => w.key)).size).toBe(l.wires.length);
                expect(new Set(l.pluses.map((p) => p.key)).size).toBe(l.pluses.length);
                expect(new Set(l.adds.map((p) => p.key)).size).toBe(l.adds.length);
                expect(l.wires.every((w) => !/NaN|Infinity/.test(w.d))).toBe(true);
            }
        });

        it(`${view}: se puede agregar en todos los lugares del flujo`, () => {
            const actions = [email(), branch([email()], []), wait(), loop([email()]), failing([])];
            const l = buildLayout(view, input(actions));
            const have = new Set(slotsOf(l).map((s) => `${pathKey(s.seqPath)}@${s.index}`));
            for (const want of ['@0', '@1', '@2', '@3', '@4', '@5', '1.then@0', '1.then@1', '1.else@0', '3.each@0', '3.each@1', '4.fail@0']) expect([want, have.has(want)]).toEqual([want, true]);
        });

        it(`${view}: cada paso recibe exactamente su conexión, y los pasos quedan dentro del recuadro`, () => {
            const actions = [email(), branch([email()], [email()]), email()];
            const l = buildLayout(view, input(actions));
            for (const n of l.nodes) {
                if (n.key === TRIGGER_KEY) continue;
                expect([n.key, l.wires.some((w) => w.ends[1] === n.key)]).toEqual([n.key, true]);
            }
            const { bounds: b } = l;
            for (const s of solids(l)) expect(s.x >= b.x - 0.5 && s.y >= b.y - 0.5 && s.x + s.w <= b.x + b.w + 0.5 && s.y + s.h <= b.y + b.h + 0.5).toBe(true);
        });
    }

    it('tarjetas: los pasos de un camino quedan dentro de su recuadro', () => {
        const l = buildLayout('cards', input([branch([email(), branch([email()], [])], [email()])]));
        for (const n of l.nodes) {
            if (!n.path || n.path.length < 3) continue;
            const box = l.boxes.find((b) => b.key === `b:${pathKey(n.path!.slice(0, -1))}`)!;
            expect([n.key, n.x >= box.x && n.x + n.w <= box.x + box.w && n.y >= box.y && n.y + n.h <= box.y + box.h]).toEqual([n.key, true]);
        }
    });

    it('momentos: cada espera del camino principal abre un momento; las de adentro de un camino, no', () => {
        const l = buildLayout('moments', input([email(), wait(), email(), branch([wait()], []), wait(5), email()]));
        expect(l.moments).toHaveLength(3);
        expect(l.moments.map((m) => m.waits.length)).toEqual([0, 1, 2]);
        expect(l.boxes.filter((b) => b.tone === 'band')).toHaveLength(3);
        // El índice de los «+» es el del flujo entero, no el de su momento.
        const last = l.adds.find((a) => a.root)!;
        expect(last.index).toBe(6);
        expect(last.w).toBeLessThan(MOMENT_W);
    });

    it('un paso «Esperar» apagado no abre un momento', () => {
        expect(buildLayout('moments', input([email(), { ...wait(), disabled: true }, email()])).moments).toHaveLength(1);
    });
});

describe('lienzo: la cámara', () => {
    const b = { x: -100, y: 0, w: 400, h: 2400 };
    it('al abrir, el flujo se lee y empieza arriba; «ver todo» lo muestra entero', () => {
        const open = fitCamera(b, 1000, 700, false);
        expect(open.z).toBeGreaterThanOrEqual(0.62);
        expect(b.y * open.z + open.y).toBeCloseTo(34, 0);
        const all = fitCamera(b, 1000, 700, true);
        expect((b.y + b.h) * all.z + all.y).toBeLessThanOrEqual(700 - 96 + 1);
    });
    it('al acercar, lo que está debajo del cursor no se mueve', () => {
        const c = { x: 30, y: 40, z: 0.8 };
        const n = zoomAt(c, 1.3, 200, 150);
        expect((200 - n.x) / n.z).toBeCloseTo((200 - c.x) / c.z, 6);
        expect((150 - n.y) / n.z).toBeCloseTo((150 - c.y) / c.z, 6);
        expect(zoomAt(c, 100, 0, 0).z).toBe(1.6);
    });
    it('mover a un paso: lo justo, y nada si ya se ve', () => {
        const c = { x: 0, y: 0, z: 1 };
        expect(reveal(c, { x: 100, y: 100, w: 200, h: 100 }, 800, 600)).toBe(c);
        const moved = reveal(c, { x: 100, y: 900, w: 200, h: 100 }, 800, 600);
        expect(900 + moved.y + 100).toBeLessThanOrEqual(600 - 92);
    });
    it('el lugar más cercano para soltar', () => {
        const slots = slotsOf(buildLayout('cards' as FlowView, input([email(), email()])));
        const near = nearestSlot(slots, 4, slots[1]!.y + 10, 140)!;
        expect(near.index).toBe(slots[1]!.index);
        expect(nearestSlot(slots, 5000, 5000, 140)).toBeNull();
    });
});
