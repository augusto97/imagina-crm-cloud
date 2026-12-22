import { flowChildLists } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';
import type { ActionSpec } from '@/types/automation';

import { getNode, parsePath, pathKey, type BranchKey, type NodePath, type SeqPath } from '../actionsTree';
import type { StepMark } from './pieces';
import { branchesOf, stepPreview, type FlowBranchInfo, type PreviewContext } from './stepPreview';

/**
 * v0.1.522 — En el celular se ve UN camino a la vez: aquí se decide cuál.
 * Todo por la ruta del paso que decide (`2` → `else`, `2.else.1` → `case0`).
 */
export type OpenBranches = Record<string, BranchKey>;

/** El camino que se ve: el que se eligió, si todavía existe; si no, el primero. */
export function visibleBranch(branches: FlowBranchInfo[], chosen: BranchKey | undefined): FlowBranchInfo | undefined {
    return branches.find((b) => b.key === chosen) ?? branches[0];
}

/** Los caminos que hay que abrir para que un paso quede a la vista. */
export function branchesAlong(key: string | null): OpenBranches {
    const path = key === null ? null : parsePath(key);
    const out: OpenBranches = {};
    if (!path) return out;
    for (let i = 1; i < path.length; i += 2) out[pathKey(path.slice(0, i))] = path[i] as BranchKey;
    return out;
}

function walk(steps: ActionSpec[], seqPath: SeqPath, visit: (spec: ActionSpec, path: NodePath) => void): void {
    steps.forEach((spec, i) => {
        const path: NodePath = [...seqPath, i];
        visit(spec, path);
        for (const kid of flowChildLists(spec)) walk(kid.actions as ActionSpec[], [...path, kid.branch], visit);
    });
}

/**
 * Por dónde se pasó, en una prueba o en una corrida: por cada paso que decide,
 * el camino con pasos marcados (primero el que se está recorriendo). Un camino
 * sin pasos no deja marcas: si el paso ya decidió, ningún otro tiene y hay uno
 * solo vacío, fue por ése.
 */
export function takenBranches(actions: ActionSpec[], marks: Record<string, StepMark> | null, runningKey: string | null): OpenBranches {
    const out: OpenBranches = {};
    if (!marks) return out;
    const passed = Object.keys(marks).filter((k) => marks[k]!.status !== 'idle');
    walk(actions, [], (spec, path) => {
        if (spec.type !== 'if_else' && spec.type !== 'switch') return;
        const key = pathKey(path);
        const branches = branchesOf(spec, []);
        const under = (keys: string[]): FlowBranchInfo | undefined => branches.find((b) => keys.some((k) => k.startsWith(`${key}.${b.key}.`)));
        let taken = (runningKey ? under([runningKey]) : undefined) ?? under(passed);
        if (!taken && marks[key]?.status === 'ok') {
            const empty = branches.filter((b) => b.steps.length === 0);
            if (empty.length === 1) taken = empty[0];
        }
        if (taken) out[key] = taken.key;
    });
    return out;
}

/**
 * Los caminos abiertos después de cambiar el flujo. Agregar, quitar o mover un
 * paso corre las rutas de los que siguen: sin esto, al poner un paso arriba el
 * que mostraba «No» volvía a «Sí». El árbol es inmutable: un paso que no se
 * tocó es el MISMO objeto y se encuentra en su lugar nuevo.
 */
export function followOpen(prev: ActionSpec[], next: ActionSpec[], open: OpenBranches): OpenBranches {
    if (prev === next || Object.keys(open).length === 0) return open;
    const before = new Set<ActionSpec>();
    walk(prev, [], (spec) => before.add(spec));
    const place = new Map<ActionSpec, string>();
    walk(next, [], (spec, path) => place.set(spec, pathKey(path)));
    const out: OpenBranches = {};
    for (const [key, branch] of Object.entries(open)) {
        const path = parsePath(key);
        const was = path ? getNode(prev, path) : undefined;
        if (!path || !was) continue;
        const moved = place.get(was);
        if (moved !== undefined) {
            out[moved] = branch;
            continue;
        }
        // Cambió por dentro (se editó, o cambió algo en sus ramas): sigue en su ruta.
        const now = getNode(next, path);
        if (now && now.type === was.type && !before.has(now)) out[key] = branch;
    }
    return out;
}

/** «Paso 2», «Paso 3.1»: para quien usa un lector de pantalla. */
export function stepNumber(path: NodePath | null): string {
    if (!path) return __('Inicio');
    return sprintf(__('Paso %s'), path.filter((p): p is number => typeof p === 'number').map((n) => n + 1).join('.'));
}

/** Dónde va a quedar el paso nuevo: la hoja del menú tapa el flujo. */
export function placeText(actions: ActionSpec[], seqPath: SeqPath, index: number, ctx: PreviewContext): string {
    const prev = index > 0 ? getNode(actions, [...seqPath, index - 1]) : undefined;
    if (prev) return sprintf(__('Después de «%s»'), stepPreview(prev, ctx).kind);
    const branch = seqPath[seqPath.length - 1];
    const owner = getNode(actions, seqPath.slice(0, -1));
    const label = owner ? branchesOf(owner, ctx.fields).find((b) => b.key === branch)?.label : undefined;
    return label === undefined ? __('Apenas empieza') : sprintf(__('Al principio de «%s»'), label);
}
