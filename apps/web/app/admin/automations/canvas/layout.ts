import type { ActionSpec } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { pathKey, type BranchKey, type NodePath, type SeqPath } from '../actionsTree';
import { branchesOf, type BranchTone, type Tone } from './stepPreview';

/**
 * v0.1.522 — Dónde va cada cosa en el lienzo, en sus tres vistas:
 *
 *  - «Tarjetas»: de arriba a abajo; los caminos, uno al lado del otro, cada uno
 *    en su recuadro.
 *  - «Mapa»: de izquierda a derecha, con figuras grandes: para ver la forma.
 *  - «Momentos»: por cuándo pasa cada cosa; cada espera abre un momento nuevo.
 *
 * Todo es puro y determinista: los altos se calculan del contenido
 * (`cardHeight`), así que nada se mide en la pantalla ni se acomoda a mano. La
 * regla que sostiene a los tres: cada bloque dice cuánto ocupa a cada lado de su
 * eje, y el que lo contiene lo ubica con ese dato — por eso nada se encima.
 */

export type FlowView = 'cards' | 'map' | 'moments';
export const FLOW_VIEWS: readonly FlowView[] = ['cards', 'map', 'moments'];
export const TRIGGER_KEY = 'trigger';

export interface PlacedNode {
    key: string;
    path: NodePath | null;
    spec: ActionSpec | null;
    tone: Tone;
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface PlacedWire {
    key: string;
    d: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    from: WireTone;
    to: WireTone;
    /** Punteada: lleva al botón de agregar, no a un paso. */
    ghost: boolean;
    /** Los pasos que une: con los dos hechos en la prueba, la conexión se enciende. */
    ends: [string | null, string | null];
    /** El camino del que sale (`2.then`), cuando une el final de un camino con lo que sigue. */
    via?: string;
    /** De dónde sale el número de «Actividad»: del paso al que llega o de la rama. */
    count: { step?: string; branch?: string } | null;
}
export type WireTone = Tone | BranchTone;

/** Un lugar donde se puede poner un paso. */
export interface Slot {
    key: string;
    seqPath: SeqPath;
    index: number;
    x: number;
    y: number;
}
export type PlacedPlus = Slot;
export interface PlacedAdd extends Slot {
    w: number;
    h: number;
    label: boolean;
    /** El final del flujo principal (el ancla de los recorridos). */
    root: boolean;
}
export interface PlacedBox {
    key: string;
    x: number;
    y: number;
    w: number;
    h: number;
    tone: BranchTone | 'band';
    /** La ruta del paso dueño (para atenuar lo que está adentro de un paso apagado). */
    owner: string | null;
}
export interface PlacedTag {
    key: string;
    x: number;
    y: number;
    text: string;
    tone: BranchTone;
    /** `2.then`: su número en «Actividad». */
    branch: string;
}
export interface PlacedCount {
    key: string;
    x: number;
    y: number;
    step: string;
}
export interface PlacedNote {
    key: string;
    path: NodePath;
    x: number;
    y: number;
    h: number;
}
export interface PlacedMoment {
    key: string;
    y: number;
    /** El largo de la línea hasta el momento siguiente. */
    len: number;
    /** El paso «Esperar» que lo abre (null = el primero). */
    wait: ActionSpec | null;
    /** Las esperas anteriores, en orden: para sumar las fechas de ejemplo. */
    waits: ActionSpec[];
    last: boolean;
}
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface FlowLayout {
    view: FlowView;
    nodes: PlacedNode[];
    wires: PlacedWire[];
    pluses: PlacedPlus[];
    adds: PlacedAdd[];
    boxes: PlacedBox[];
    tags: PlacedTag[];
    counts: PlacedCount[];
    notes: PlacedNote[];
    moments: PlacedMoment[];
    hint: Rect | null;
    bounds: Rect;
}

export interface LayoutInput {
    actions: ActionSpec[];
    fields: FieldEntity[];
    toneOf: (type: string) => Tone;
    /** El alto de la tarjeta de un paso (o del disparador: `null`). */
    heightOf: (spec: ActionSpec | null, key: string) => number;
    noteHeightOf: (spec: ActionSpec) => number;
    /** Dónde va la tarjeta de sugerencia (al final de esa secuencia). */
    hintAt?: SeqPath | null;
}

export const NOTE_W = 164;
export const HINT_H = 132;
const NOTE_GAP = 24;

interface Item {
    key: string;
    path: NodePath;
    spec: ActionSpec;
    noteH: number;
    lanes: Lane[];
    fail: Lane | null;
}
interface Lane {
    key: BranchKey;
    label: string;
    tone: BranchTone;
    seqPath: SeqPath;
    items: Item[];
}

function buildItems(actions: ActionSpec[], seqPath: SeqPath, input: LayoutInput): Item[] {
    return actions.map((spec, i) => {
        const path: NodePath = [...seqPath, i];
        const lanes = branchesOf(spec, input.fields).map((b) => ({
            key: b.key,
            label: b.label,
            tone: b.tone,
            seqPath: [...path, b.key] as SeqPath,
            items: buildItems(b.steps, [...path, b.key], input),
        }));
        return {
            key: pathKey(path),
            path,
            spec,
            noteH: input.noteHeightOf(spec),
            lanes: lanes.filter((l) => l.tone !== 'fail'),
            fail: lanes.find((l) => l.tone === 'fail') ?? null,
        };
    });
}

function emptyLayout(view: FlowView): FlowLayout {
    return { view, nodes: [], wires: [], pluses: [], adds: [], boxes: [], tags: [], counts: [], notes: [], moments: [], hint: null, bounds: { x: 0, y: 0, w: 0, h: 0 } };
}

function finish(out: FlowLayout): FlowLayout {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const eat = (x: number, y: number, w: number, h: number): void => {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + w);
        y1 = Math.max(y1, y + h);
    };
    for (const n of out.nodes) eat(n.x, n.y, n.w, n.h);
    // En el mapa, el nombre va debajo de la figura y es más ancho que ella.
    if (out.view === 'map') for (const n of out.nodes) eat(n.x + n.w / 2 - 75, n.y - 12, 150, n.h + MAP_LABEL + 12);
    for (const b of out.boxes) eat(b.x, b.y - 14, b.w, b.h + 14);
    for (const a of out.adds) eat(a.x, a.y, a.w, a.h);
    for (const n of out.notes) eat(n.x, n.y, NOTE_W, n.h);
    for (const m of out.moments) eat(0, m.y, 160, 60);
    if (out.hint) eat(out.hint.x, out.hint.y, out.hint.w, out.hint.h);
    out.bounds = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    return out;
}

const n1 = (v: number): number => Math.round(v * 10) / 10;
const vCurve = (x1: number, y1: number, x2: number, y2: number): string => {
    const o = Math.max(30, (y2 - y1) * 0.55);
    return `M${n1(x1)} ${n1(y1)}C${n1(x1)} ${n1(y1 + o)} ${n1(x2)} ${n1(y2 - o)} ${n1(x2)} ${n1(y2)}`;
};
const hCurve = (x1: number, y1: number, x2: number, y2: number): string => {
    const o = Math.max(34, (x2 - x1) * 0.55);
    return `M${n1(x1)} ${n1(y1)}C${n1(x1 + o)} ${n1(y1)} ${n1(x2 - o)} ${n1(y2)} ${n1(x2)} ${n1(y2)}`;
};

// ───────────────────────────── Tarjetas (vertical) ─────────────────────────────

export const CARD_W = 328;
const HALF = CARD_W / 2;
/** El encabezado de la tarjeta: a su altura sale «Si falla». */
const HEADER = 64;
const V = { gap: 54, gapIn: 46, drop: 88, join: 74, laneTop: 34, laneSide: 18, laneBottom: 18, laneGap: 20, add: 42, addGap: 18, failGap: 44 };

/** Cuánto ocupa un bloque a la izquierda y a la derecha de su eje, y de alto. */
interface VExt {
    l: number;
    r: number;
    h: number;
}

function cardsLayout(input: LayoutInput): FlowLayout {
    const out = emptyLayout('cards');
    const items = buildItems(input.actions, [], input);
    const hintKey = input.hintAt ? pathKey(input.hintAt) : null;
    const memo = new Map<string, VExt>();

    const laneExt = (lane: Lane): VExt => {
        const seq = seqExt(lane.items, lane.seqPath);
        return { l: seq.l + V.laneSide, r: seq.r + V.laneSide, h: V.laneTop + seq.h + V.laneBottom };
    };
    const lanesExt = (lanes: Lane[]): { w: number; h: number; exts: VExt[] } => {
        const exts = lanes.map(laneExt);
        return { w: exts.reduce((s, e) => s + e.l + e.r, 0) + V.laneGap * Math.max(0, exts.length - 1), h: Math.max(0, ...exts.map((e) => e.h)), exts };
    };
    const itemExt = (it: Item): VExt => {
        const hit = memo.get(it.key);
        if (hit) return hit;
        const card = input.heightOf(it.spec, it.key);
        let l = HALF + (it.noteH > 0 ? NOTE_GAP + NOTE_W : 0);
        let r = HALF;
        let h = Math.max(card, it.noteH > 0 ? it.noteH + 8 : 0);
        if (it.lanes.length > 0) {
            const box = lanesExt(it.lanes);
            l = Math.max(l, box.w / 2);
            r = Math.max(r, box.w / 2);
            h = Math.max(h, card + V.drop + box.h);
        }
        if (it.fail) {
            const f = laneExt(it.fail);
            r += V.failGap + f.l + f.r;
            h = Math.max(h, f.h);
        }
        const ext = { l, r, h };
        memo.set(it.key, ext);
        return ext;
    };
    /** Un paso deja más aire debajo si tiene caminos (o un «Si falla») que juntar. */
    const gapAfter = (it: Item, inner: boolean): number => (it.lanes.length > 0 ? V.join : inner ? V.gapIn : V.gap);
    const seqExt = (list: Item[], seqPath: SeqPath): VExt => {
        const inner = seqPath.length > 0;
        const ext: VExt = { l: HALF, r: HALF, h: 0 };
        list.forEach((it, i) => {
            const e = itemExt(it);
            ext.l = Math.max(ext.l, e.l);
            ext.r = Math.max(ext.r, e.r);
            ext.h += e.h + (i < list.length - 1 ? gapAfter(it, inner) : it.lanes.length > 0 ? V.join : V.addGap);
        });
        if (hintKey === pathKey(seqPath)) ext.h += HINT_H + 14;
        ext.h += V.add;
        return ext;
    };

    /** Coloca una secuencia con su eje en `cx`; devuelve el fondo. */
    const placeSeq = (list: Item[], seqPath: SeqPath, cx: number, top: number, lead: { key: string; tone: WireTone; y: number } | null): number => {
        const inner = seqPath.length > 0;
        let y = top;
        /** Lo que baja hasta el próximo elemento: el paso anterior, o el final de sus caminos. */
        let from: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string }> = lead ? [{ x: cx, y: lead.y, tone: lead.tone, key: lead.key }] : [];
        const connect = (toY: number, tone: WireTone, key: string | null, ghost: boolean, index: number): void => {
            for (const [i, f] of from.entries()) {
                out.wires.push({
                    key: `v:${pathKey(seqPath)}:${index}:${i}`,
                    d: vCurve(f.x, f.y, cx, toY),
                    x1: f.x,
                    y1: f.y,
                    x2: cx + (f.x === cx ? 0.01 : 0),
                    y2: toY,
                    from: f.tone,
                    to: tone,
                    ghost,
                    ends: [f.key, key],
                    via: f.via,
                    count: key ? { step: key } : null,
                });
            }
        };
        list.forEach((it, i) => {
            const tone = input.toneOf(it.spec.type);
            const card = input.heightOf(it.spec, it.key);
            const ext = itemExt(it);
            if (from.length > 0) {
                connect(y, tone, it.key, false, i);
                // Con una sola llegada, el «+» va en la mitad; si se juntan varias, donde ya son una.
                const py = from.length === 1 ? (from[0]!.y + y) / 2 : y - 25;
                out.pluses.push({ key: `p:${pathKey(seqPath)}:${i}`, seqPath, index: i, x: cx, y: py });
                out.counts.push({ key: `c:${it.key}`, step: it.key, x: cx + 46, y: py });
            }
            out.nodes.push({ key: it.key, path: it.path, spec: it.spec, tone, x: cx - HALF, y, w: CARD_W, h: card });
            if (it.noteH > 0) out.notes.push({ key: it.key, path: it.path, x: cx - HALF - NOTE_GAP - NOTE_W, y: y + 8, h: it.noteH });
            const bottom = y + card;
            from = [{ x: cx, y: bottom, tone, key: it.key }];
            if (it.lanes.length > 0) {
                const box = lanesExt(it.lanes);
                const laneY = bottom + V.drop;
                const n = it.lanes.length;
                const spread = n > 1 ? Math.min(92, (CARD_W - 70) / (n - 1)) : 0;
                let x = cx - box.w / 2;
                from = [];
                it.lanes.forEach((lane, li) => {
                    const e = box.exts[li]!;
                    const lx = x + e.l;
                    const sx = cx + (li - (n - 1) / 2) * spread;
                    out.boxes.push({ key: `b:${it.key}.${lane.key}`, x, y: laneY, w: e.l + e.r, h: box.h, tone: lane.tone, owner: it.key });
                    placeLane(it, lane, lx, laneY, { x: sx, y: bottom, tone });
                    from.push({ x: lx, y: laneY + box.h, tone: lane.tone, key: null, via: `${it.key}.${lane.key}` });
                    x += e.l + e.r + V.laneGap;
                });
            }
            if (it.fail) {
                const f = laneExt(it.fail);
                const x = cx + ext.r - f.l - f.r;
                out.boxes.push({ key: `b:${it.key}.fail`, x, y, w: f.l + f.r, h: f.h, tone: 'fail', owner: it.key });
                const wy = y + Math.min(HEADER / 2, card / 2);
                out.wires.push({
                    key: `f:${it.key}`,
                    d: hCurve(cx + HALF, wy, x, wy),
                    x1: cx + HALF,
                    y1: wy,
                    x2: x,
                    y2: wy + 0.01,
                    from: tone,
                    to: 'fail',
                    ghost: true,
                    ends: [it.key, null],
                    count: null,
                });
                out.tags.push({ key: `t:${it.key}.fail`, x: x + f.l, y, text: it.fail.label, tone: 'fail', branch: `${it.key}.fail` });
                placeSeq(it.fail.items, it.fail.seqPath, x + f.l, y + V.laneTop, null);
            }
            y += ext.h + (i < list.length - 1 ? gapAfter(it, inner) : it.lanes.length > 0 ? V.join : V.addGap);
        });
        const last = list[list.length - 1];
        // La raíz sin pasos: el botón cuelga del disparador.
        if (hintKey === pathKey(seqPath)) {
            out.hint = { x: cx - HALF, y, w: CARD_W, h: HINT_H };
            y += HINT_H + 14;
        }
        if (from.length > 0 && (last?.lanes.length || (list.length === 0 && lead))) connect(out.hint && hintKey === pathKey(seqPath) ? out.hint.y : y, input.toneOf(''), null, true, list.length);
        out.adds.push({ key: `a:${pathKey(seqPath)}`, seqPath, index: list.length, x: cx - HALF, y, w: CARD_W, h: V.add, label: true, root: !inner });
        return y + V.add;
    };
    const placeLane = (it: Item, lane: Lane, lx: number, laneY: number, start: { x: number; y: number; tone: Tone }): void => {
        const first = lane.items[0];
        out.wires.push({
            key: `l:${it.key}.${lane.key}`,
            d: vCurve(start.x, start.y, lx, laneY - 12),
            x1: start.x,
            y1: start.y,
            x2: lx + (start.x === lx ? 0.01 : 0),
            y2: laneY - 12,
            from: start.tone,
            to: lane.tone,
            ghost: false,
            ends: [it.key, first?.key ?? null],
            count: { branch: `${it.key}.${lane.key}` },
        });
        out.tags.push({ key: `t:${it.key}.${lane.key}`, x: lx, y: laneY, text: lane.label, tone: lane.tone, branch: `${it.key}.${lane.key}` });
        // Con el camino vacío, su botón ya dice «Agregar un paso».
        if (first) out.pluses.push({ key: `p:${pathKey(lane.seqPath)}:0`, seqPath: lane.seqPath, index: 0, x: (start.x + lx) / 2, y: (start.y + laneY - 12) / 2 });
        placeSeq(lane.items, lane.seqPath, lx, laneY + V.laneTop, null);
    };

    const th = input.heightOf(null, TRIGGER_KEY);
    out.nodes.push({ key: TRIGGER_KEY, path: null, spec: null, tone: 'teal', x: -HALF, y: 0, w: CARD_W, h: th });
    placeSeq(items, [], 0, th + V.gap, { key: TRIGGER_KEY, tone: 'teal', y: th });
    return finish(out);
}

// ───────────────────── Mapa y Momentos (de izquierda a derecha) ─────────────────────

/** Cuánto ocupa un bloque de ancho, y por encima y por debajo de su eje. */
interface HExt {
    w: number;
    u: number;
    d: number;
}
interface HStyle {
    nodeW: number;
    /** Alto de la figura o de la tarjeta. */
    nodeH: (spec: ActionSpec | null, key: string) => number;
    /** Lo que se escribe debajo de la figura (en el mapa). */
    below: number;
    gap: number;
    /** Del paso que decide a la primera figura de cada camino. */
    drop: number;
    /** Del final de los caminos a lo que sigue. */
    join: number;
    /** Aire entre un camino y el de abajo. */
    stack: number;
    /** Separación mínima entre los ejes de dos caminos (para que las curvas respiren). */
    pitch: number;
    add: number;
    hint: boolean;
}

export const SHAPE = 88;
export const MAP_LABEL = 72;
export const MOMENT_W = 246;
const MAP: HStyle = { nodeW: SHAPE, nodeH: () => SHAPE, below: MAP_LABEL, gap: 76, drop: 144, join: 96, stack: 40, pitch: 300, add: 48, hint: false };
const FRAME = { x: 26, top: 40, bottom: 24 };
const PLUS_GAP = 26;

interface HLaneBox {
    lane: Lane;
    ext: HExt;
    /** Dónde queda su eje respecto del eje del paso. */
    at: number;
}

class HorizontalEngine {
    private readonly memo = new Map<string, HExt>();
    constructor(
        private readonly out: FlowLayout,
        private readonly input: LayoutInput,
        private readonly s: HStyle,
    ) {}

    private nodeExt(spec: ActionSpec | null, key: string, noteH: number): HExt {
        const h = this.s.nodeH(spec, key);
        return { w: this.s.nodeW, u: h / 2 + (noteH > 0 ? noteH + 18 : 0), d: h / 2 + this.s.below };
    }

    private laneExt(lane: Lane): HExt {
        const e = this.seqExt(lane.items, lane.seqPath);
        // El marco de una repetición rodea sus pasos.
        return lane.tone === 'each' ? { w: e.w + FRAME.x * 2, u: e.u + FRAME.top, d: e.d + FRAME.bottom } : e;
    }

    private lanes(it: Item): { boxes: HLaneBox[]; w: number; u: number; d: number } {
        const exts = it.lanes.map((lane) => ({ lane, ext: this.laneExt(lane) }));
        const at: number[] = [];
        exts.forEach(({ ext }, i) => {
            const prev = exts[i - 1];
            at.push(i === 0 ? 0 : at[i - 1]! + Math.max(prev!.ext.d + this.s.stack + ext.u, exts.length === 2 ? this.s.pitch : 0));
        });
        // El paso que decide queda a la altura del medio de sus caminos.
        const mid = at.length > 0 ? (at[0]! + at[at.length - 1]!) / 2 : 0;
        const boxes: HLaneBox[] = exts.map((e, i) => ({ ...e, at: at[i]! - mid }));
        const own = this.nodeExt(it.spec, it.key, it.noteH);
        let u = own.u;
        let d = own.d;
        for (const b of boxes) {
            u = Math.max(u, b.ext.u - b.at);
            d = Math.max(d, b.at + b.ext.d);
        }
        if (it.fail) {
            const ext = this.laneExt(it.fail);
            const pos = d + this.s.stack + ext.u;
            boxes.push({ lane: it.fail, ext, at: pos });
            d = pos + ext.d;
        }
        return { boxes, w: boxes.length > 0 ? this.s.drop + Math.max(...boxes.map((b) => b.ext.w)) : 0, u, d };
    }

    itemExt(it: Item): HExt {
        const hit = this.memo.get(it.key);
        if (hit) return hit;
        const l = this.lanes(it);
        const ext = { w: this.s.nodeW + l.w, u: l.u, d: l.d };
        this.memo.set(it.key, ext);
        return ext;
    }

    private gapAfter(it: Item): number {
        return it.lanes.length > 0 ? this.s.join : this.s.gap;
    }

    private hintHere(seqPath: SeqPath): boolean {
        return this.s.hint && !!this.input.hintAt && pathKey(this.input.hintAt) === pathKey(seqPath);
    }

    seqExt(list: Item[], seqPath: SeqPath, end = true): HExt {
        const ext: HExt = { w: 0, u: this.s.add / 2, d: this.s.add / 2 };
        list.forEach((it, i) => {
            const e = this.itemExt(it);
            ext.w += e.w + (i < list.length - 1 || end ? this.gapAfter(it) : 0);
            ext.u = Math.max(ext.u, e.u);
            ext.d = Math.max(ext.d, e.d);
        });
        if (this.hintHere(seqPath)) {
            ext.w += this.s.nodeW + 20;
            ext.u = Math.max(ext.u, HINT_H / 2);
            ext.d = Math.max(ext.d, HINT_H / 2);
        }
        if (end) ext.w += this.s.add;
        return ext;
    }

    private wire(w: Omit<PlacedWire, 'd'> & { d?: string }): void {
        this.out.wires.push({ ...w, d: w.d ?? hCurve(w.x1, w.y1, w.x2, w.y2) });
    }

    /**
     * Coloca una secuencia sobre el eje `y` a partir de `x`. `from` es de dónde
     * llega; `next` es que algo sigue después de ella (los caminos se juntan).
     * Devuelve por dónde se sale.
     */
    placeSeq(
        list: Item[],
        seqPath: SeqPath,
        x: number,
        y: number,
        from: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string }>,
        opts: { end: boolean; root: boolean; lane?: Lane; owner?: string },
    ): { x: number; y: number; exits: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string }> } {
        const s = this.s;
        let cx = x;
        let incoming = from;
        const arrive = (toX: number, tone: WireTone, key: string | null, ghost: boolean, index: number): void => {
            for (const [i, f] of incoming.entries()) {
                const inLane = index === 0 && opts.lane !== undefined;
                this.wire({
                    key: `h${ghost ? (this.out.hint && f.key === null && f.x === this.out.hint.x + s.nodeW ? 'a' : 'g') : ''}:${pathKey(seqPath)}:${index}:${i}`,
                    x1: f.x,
                    y1: f.y,
                    x2: toX,
                    y2: y + (f.y === y ? 0.01 : 0),
                    from: f.tone,
                    to: inLane ? opts.lane!.tone : tone,
                    ghost,
                    ends: [f.key, key],
                    via: f.via,
                    count: inLane ? { branch: `${opts.owner}.${opts.lane!.key}` } : key ? { step: key } : null,
                });
            }
        };
        list.forEach((it, i) => {
            const tone = this.input.toneOf(it.spec.type);
            const h = s.nodeH(it.spec, it.key);
            if (incoming.length > 0) {
                arrive(cx, tone, it.key, false, i);
                const first = i === 0 && opts.lane !== undefined;
                const px = incoming.length === 1 && !first ? (incoming[0]!.x + cx) / 2 : cx - PLUS_GAP;
                this.out.pluses.push({ key: `p:${pathKey(seqPath)}:${i}`, seqPath, index: i, x: px, y });
                if (!first) this.out.counts.push({ key: `c:${it.key}`, step: it.key, x: px, y: y - 28 });
            }
            this.out.nodes.push({ key: it.key, path: it.path, spec: it.spec, tone, x: cx, y: y - h / 2, w: s.nodeW, h });
            if (it.noteH > 0) this.out.notes.push({ key: it.key, path: it.path, x: cx + s.nodeW / 2 - NOTE_W / 2, y: y - h / 2 - it.noteH - 18, h: it.noteH });
            const right = cx + s.nodeW;
            incoming = [{ x: right, y, tone, key: it.key }];
            const l = this.lanes(it);
            if (l.boxes.length > 0) {
                const childX = right + s.drop;
                const exits: typeof incoming = [];
                for (const b of l.boxes) {
                    const by = y + b.at;
                    const start = [{ x: right, y, tone: tone as WireTone, key: it.key }];
                    const framed = b.lane.tone === 'each';
                    const inX = childX + (framed ? FRAME.x : 0);
                    if (framed) {
                        this.out.boxes.push({ key: `b:${it.key}.${b.lane.key}`, x: childX, y: by - b.ext.u, w: b.ext.w, h: b.ext.u + b.ext.d, tone: 'each', owner: it.key });
                        this.out.tags.push({ key: `t:${it.key}.${b.lane.key}`, x: childX + b.ext.w / 2, y: by - b.ext.u, text: b.lane.label, tone: b.lane.tone, branch: `${it.key}.${b.lane.key}` });
                    } else {
                        this.out.tags.push({ key: `t:${it.key}.${b.lane.key}`, // Con tres caminos o más van más juntos: el nombre se corre hacia donde ya se separaron.
                            ...pointOn(right, y, inX, by, l.boxes.length > 2 ? 0.56 : 0.42), text: b.lane.label, tone: b.lane.tone, branch: `${it.key}.${b.lane.key}` });
                    }
                    const res = this.placeSeq(b.lane.items, b.lane.seqPath, inX, by, start, { end: true, root: false, lane: b.lane, owner: it.key });
                    // «Si falla» termina ahí: no vuelve al camino principal.
                    if (b.lane.tone !== 'fail') exits.push({ ...(framed ? { x: childX + b.ext.w, y: by, key: null } : res.exits[0]!), tone: b.lane.tone, via: `${it.key}.${b.lane.key}` });
                }
                if (it.lanes.length > 0) incoming = exits;
            }
            cx += this.itemExt(it).w + (i < list.length - 1 || opts.end ? this.gapAfter(it) : 0);
        });
        if (this.hintHere(seqPath)) {
            this.out.hint = { x: cx, y: y - HINT_H / 2, w: s.nodeW, h: HINT_H };
            arrive(cx, 'slate', null, true, list.length);
            incoming = [{ x: cx + s.nodeW, y, tone: 'slate', key: null }];
            cx += s.nodeW + 20;
        }
        if (!opts.end) return { x: cx, y, exits: incoming };
        arrive(cx, 'slate', null, true, list.length);
        this.out.adds.push({ key: `a:${pathKey(seqPath)}`, seqPath, index: list.length, x: cx, y: y - s.add / 2, w: s.add, h: s.add, label: false, root: opts.root });
        return { x: cx + s.add, y, exits: [{ x: cx + s.add, y, tone: 'slate', key: null }] };
    }
}

/** El punto de una curva horizontal a la fracción `t`. */
function pointOn(x1: number, y1: number, x2: number, y2: number, t: number): { x: number; y: number } {
    const o = Math.max(34, (x2 - x1) * 0.55);
    const b = (a: number, c1: number, c2: number, d: number): number => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * c1 + 3 * (1 - t) * t ** 2 * c2 + t ** 3 * d;
    return { x: b(x1, x1 + o, x2 - o, x2), y: b(y1, y1, y2, y2) };
}

function mapLayout(input: LayoutInput): FlowLayout {
    const out = emptyLayout('map');
    const items = buildItems(input.actions, [], input);
    const engine = new HorizontalEngine(out, input, MAP);
    out.nodes.push({ key: TRIGGER_KEY, path: null, spec: null, tone: 'teal', x: 0, y: -SHAPE / 2, w: SHAPE, h: SHAPE });
    engine.placeSeq(items, [], SHAPE + MAP.gap, 0, [{ x: SHAPE, y: 0, tone: 'teal', key: TRIGGER_KEY }], { end: true, root: true });
    return finish(out);
}

const M = { left: 168, pad: 22, between: 34, wait: 64 };

/** ¿Este paso abre un momento nuevo? Sólo las esperas del camino principal. */
export function opensMoment(spec: ActionSpec): boolean {
    return (spec.type === 'wait' || spec.type === 'wait_approval') && spec.disabled !== true;
}

function momentsLayout(input: LayoutInput): FlowLayout {
    const out = emptyLayout('moments');
    const items = buildItems(input.actions, [], input);
    const style: HStyle = { nodeW: MOMENT_W, nodeH: input.heightOf, below: 0, gap: 42, drop: 92, join: 84, stack: 34, pitch: 0, add: 40, hint: true };
    const engine = new HorizontalEngine(out, input, style);
    // Se parte por las esperas: cada grupo es un momento, con la espera que lo abre.
    const groups: Array<{ wait: Item | null; items: Item[] }> = [{ wait: null, items: [] }];
    for (const it of items) {
        if (opensMoment(it.spec)) groups.push({ wait: it, items: [] });
        else groups[groups.length - 1]!.items.push(it);
    }
    const x0 = M.left + M.pad;
    const cx = x0 + MOMENT_W / 2;
    const th = input.heightOf(null, TRIGGER_KEY);
    const waits: ActionSpec[] = [];
    let y = 0;
    let width = 0;
    let pending: { tone: WireTone; key: string; y: number } | null = null;
    groups.forEach((g, gi) => {
        const last = gi === groups.length - 1;
        const first = gi === 0;
        if (g.wait) {
            // La espera, entre un momento y el siguiente.
            y += M.between;
            const w = g.wait;
            const h = input.heightOf(w.spec, w.key);
            out.nodes.push({ key: w.key, path: w.path, spec: w.spec, tone: 'amber', x: x0, y, w: MOMENT_W, h });
            if (w.noteH > 0) out.notes.push({ key: w.key, path: w.path, x: x0 + MOMENT_W + 24, y: y - 8, h: w.noteH });
            waits.push(w.spec);
            pending = { tone: 'amber', key: w.key, y: y + h };
            y += Math.max(h, w.noteH > 0 ? w.noteH - 8 : 0) + M.between;
        }
        const index = g.items[0] ? (g.items[0].path[0] as number) : g.wait ? (g.wait.path[0] as number) + 1 : 0;
        const ext = engine.seqExt(g.items, [], last);
        const own = first ? { u: th / 2, d: th / 2, w: MOMENT_W + style.gap } : { u: 0, d: 0, w: 0 };
        const u = Math.max(ext.u, own.u);
        const d = Math.max(ext.d, own.d);
        const axis = y + M.pad + u;
        const top = y;
        const bandH = M.pad * 2 + u + d;
        out.boxes.push({ key: `band:${gi}`, x: M.left, y, w: 0, h: bandH, tone: 'band', owner: null });
        out.moments.push({ key: `m:${gi}`, y: top, len: 0, wait: g.wait?.spec ?? null, waits: [...waits], last });
        // Los pasos de este momento conservan su lugar en el flujo: el índice viaja en su ruta.
        const at = placeBand(engine, out, input, g.items, index, first ? x0 + MOMENT_W + style.gap : x0, axis, first, pending, cx, last, th, x0, style);
        width = Math.max(width, at.right + M.pad - M.left);
        y += bandH;
        pending = null;
        const next = groups[gi + 1];
        if (next?.wait) {
            const waitTop = y + M.between;
            const waitH = input.heightOf(next.wait.spec, next.wait.key);
            leadToWait(out, at.exits, next.wait, waitTop, waitH, x0, cx);
        }
    });
    for (const b of out.boxes) if (b.tone === 'band') b.w = width;
    out.moments.forEach((m, i) => {
        const next = out.moments[i + 1];
        m.len = next ? next.y - m.y - 14 : Math.max(60, y - m.y - 40);
    });
    return finish(out);
}

/** Los pasos de un momento, sobre un mismo renglón. */
function placeBand(
    engine: HorizontalEngine,
    out: FlowLayout,
    input: LayoutInput,
    items: Item[],
    index: number,
    x: number,
    axis: number,
    first: boolean,
    pending: { tone: WireTone; key: string; y: number } | null,
    cx: number,
    last: boolean,
    th: number,
    x0: number,
    style: HStyle,
): { right: number; exits: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string; bottom?: number; cx?: number }> } {
    let from: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string }> = [];
    if (first) {
        out.nodes.push({ key: TRIGGER_KEY, path: null, spec: null, tone: 'teal', x: x0, y: axis - th / 2, w: MOMENT_W, h: th });
        from = [{ x: x0 + MOMENT_W, y: axis, tone: 'teal', key: TRIGGER_KEY }];
    }
    const beforePluses = out.pluses.length;
    const beforeWires = out.wires.length;
    const beforeAdds = out.adds.length;
    const res = engine.placeSeq(items, [], x, axis, from, { end: last, root: true });
    // El motor numera desde cero; aquí el momento empieza en `index` del flujo.
    for (let i = beforePluses; i < out.pluses.length; i++) {
        const p = out.pluses[i]!;
        if (p.seqPath.length === 0) out.pluses[i] = { ...p, index: p.index + index, key: `p::${p.index + index}` };
    }
    for (let i = beforeWires; i < out.wires.length; i++) out.wires[i] = { ...out.wires[i]!, key: `${out.wires[i]!.key}@${index}` };
    for (let i = beforeAdds; i < out.adds.length; i++) {
        const a = out.adds[i]!;
        if (a.seqPath.length === 0) out.adds[i] = { ...a, index: a.index + index };
    }
    if (pending) {
        const target = items[0];
        const h = target ? input.heightOf(target.spec, target.key) : style.add;
        const toY = axis - h / 2;
        const tx = target ? cx : x0 + style.add / 2;
        const tone: WireTone = target ? input.toneOf(target.spec.type) : 'slate';
        out.wires.push({
            key: `w:${index}`,
            d: vCurve(target ? cx : tx, pending.y, tx, toY),
            x1: tx,
            y1: pending.y,
            x2: tx + 0.01,
            y2: toY,
            from: pending.tone,
            to: tone,
            ghost: !target,
            ends: [pending.key, target?.key ?? null],
            count: target ? { step: target.key } : null,
        });
        if (target) {
            out.pluses.push({ key: `p::${index}`, seqPath: [], index, x: cx, y: (pending.y + toY) / 2 });
            out.counts.push({ key: `c:${target.key}`, step: target.key, x: cx + 46, y: (pending.y + toY) / 2 });
        }
    }
    // Un momento sin pasos y que no es el último: se le puede poner uno.
    if (items.length === 0 && !last && !first) {
        out.adds.push({ key: `a:m${index}`, seqPath: [], index, x: x0, y: axis - style.add / 2, w: style.add, h: style.add, label: false, root: false });
        return { right: x0 + MOMENT_W, exits: [{ x: x0 + style.add, y: axis, tone: 'slate', key: null, bottom: axis + style.add / 2, cx: x0 + style.add / 2 }] };
    }
    const lastItem = items[items.length - 1];
    const plain = !lastItem || lastItem.lanes.length === 0;
    const exits = res.exits.map((e) => {
        if (!plain) return e;
        const h = lastItem ? input.heightOf(lastItem.spec, lastItem.key) : th;
        return { ...e, bottom: axis + h / 2, cx: e.x - MOMENT_W / 2 };
    });
    return { right: Math.max(res.x, x0 + MOMENT_W), exits };
}

/** Del último paso de un momento a la espera que abre el siguiente. */
function leadToWait(
    out: FlowLayout,
    exits: Array<{ x: number; y: number; tone: WireTone; key: string | null; via?: string; bottom?: number; cx?: number }>,
    wait: Item,
    top: number,
    h: number,
    x0: number,
    cx: number,
): void {
    const index = wait.path[0] as number;
    const midY = top + h / 2;
    const right = x0 + MOMENT_W;
    // Con caminos, se juntan primero a la derecha y de ahí bajan.
    const plain = exits.length === 1 && exits[0]!.bottom !== undefined;
    const jointX = plain ? exits[0]!.cx! : Math.max(...exits.map((e) => e.x)) + 34;
    let plus = { x: cx, y: 0 };
    exits.forEach((e, i) => {
        const r = 18;
        let d: string;
        let x1 = e.x;
        let y1 = e.y;
        let x2 = right;
        let y2 = midY;
        if (plain) {
            x1 = e.cx!;
            y1 = e.bottom!;
            if (Math.abs(e.cx! - cx) < 1 || e.cx! < right + r) {
                x2 = Math.min(Math.max(e.cx!, x0 + 20), right - 20);
                y2 = top;
                d = vCurve(x1, y1, x2, y2);
                plus = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
                x2 += 0.01;
            } else {
                d = `M${n1(x1)} ${n1(y1)}V${n1(midY - r)}Q${n1(x1)} ${n1(midY)} ${n1(x1 - r)} ${n1(midY)}H${n1(right)}`;
                plus = { x: (right + x1) / 2, y: midY };
            }
        } else {
            d = `M${n1(x1)} ${n1(y1)}H${n1(jointX - r)}Q${n1(jointX)} ${n1(y1)} ${n1(jointX)} ${n1(y1 + r)}V${n1(midY - r)}Q${n1(jointX)} ${n1(midY)} ${n1(jointX - r)} ${n1(midY)}H${n1(right)}`;
            plus = { x: right + 46, y: midY };
        }
        out.wires.push({ key: `wt:${wait.key}:${i}`, d, x1, y1, x2, y2, from: e.tone, to: 'amber', ghost: false, ends: [e.key, wait.key], via: e.via, count: { step: wait.key } });
    });
    out.pluses.push({ key: `p::${index}`, seqPath: [], index, ...plus });
    out.counts.push({ key: `c:${wait.key}`, step: wait.key, x: plus.x + (plain && plus.y !== midY ? 46 : 0), y: plus.y - (plain && plus.y !== midY ? 0 : 28) });
}

export function buildLayout(view: FlowView, input: LayoutInput): FlowLayout {
    if (view === 'map') return mapLayout(input);
    return view === 'moments' ? momentsLayout(input) : cardsLayout(input);
}

/** Todos los lugares donde se puede soltar un paso. */
export function slotsOf(layout: FlowLayout): Slot[] {
    return [...layout.pluses, ...layout.adds.map((a) => ({ key: a.key, seqPath: a.seqPath, index: a.index, x: a.x + a.w / 2, y: a.y + a.h / 2 }))];
}

/** El lugar más cercano a un punto del lienzo (dentro de `max`). */
export function nearestSlot(slots: Slot[], x: number, y: number, max: number): Slot | null {
    let best: Slot | null = null;
    let dist = max;
    for (const s of slots) {
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < dist) {
            dist = d;
            best = s;
        }
    }
    return best;
}

// ───────────────────────────── La cámara del lienzo ─────────────────────────────

export interface Camera {
    x: number;
    y: number;
    z: number;
}
export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 1.6;
/** Al abrir, el flujo se lee: si no entra entero, se ve el principio. */
const OPEN_MIN = 0.78;
const OPEN_MAX = 1.1;

export function clampZoom(z: number): number {
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Todo el flujo a la vista (`all`), o el principio a un tamaño que se lea. */
export function fitCamera(b: Rect, w: number, h: number, all: boolean, start: Rect = b, pad = { t: 34, b: 96, x: 36 }): Camera {
    if (w <= 0 || h <= 0 || b.w <= 0 || b.h <= 0) return { x: w / 2, y: pad.t, z: 1 };
    const zw = (w - pad.x * 2) / b.w;
    const zh = (h - pad.t - pad.b) / b.h;
    const whole = Math.min(zw, zh);
    const z = all ? clampZoom(Math.min(whole, OPEN_MAX)) : Math.min(OPEN_MAX, Math.max(whole, Math.max(OPEN_MIN, Math.min(0.84, zw))));
    const wide = b.w * z > w - pad.x * 2;
    const tall = b.h * z > h - pad.t - pad.b;
    return {
        z,
        // Lo que no entra se corta por el final: el principio queda siempre a la vista
        // (al centro si el flujo se abre hacia los dos lados).
        x: wide ? Math.min(pad.x - b.x * z, Math.max(w - pad.x - (b.x + b.w) * z, start === b ? Number.NEGATIVE_INFINITY : w / 2 - (start.x + start.w / 2) * z)) : (w - b.w * z) / 2 - b.x * z,
        y: tall ? pad.t - b.y * z : pad.t + (h - pad.t - pad.b - b.h * z) / 2 - b.y * z,
    };
}

/** Acerca o aleja dejando quieto el punto (`px`, `py`) de la pantalla. */
export function zoomAt(c: Camera, k: number, px: number, py: number): Camera {
    const z = clampZoom(c.z * k);
    return { z, x: px - ((px - c.x) / c.z) * z, y: py - ((py - c.y) / c.z) * z };
}

/** Mueve lo justo para que un paso se vea entero (con aire alrededor). */
export function reveal(c: Camera, r: Rect, w: number, h: number, pad = { t: 24, b: 92, x: 28 }): Camera {
    const left = r.x * c.z + c.x;
    const top = r.y * c.z + c.y;
    const right = left + r.w * c.z;
    const bottom = top + r.h * c.z;
    let { x, y } = c;
    if (right > w - pad.x) x -= right - (w - pad.x);
    if (left < pad.x) x += pad.x - left;
    if (bottom > h - pad.b) y -= bottom - (h - pad.b);
    if (top < pad.t) y += pad.t - top;
    return x === c.x && y === c.y ? c : { ...c, x, y };
}
