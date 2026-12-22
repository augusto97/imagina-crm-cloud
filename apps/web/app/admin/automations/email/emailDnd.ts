import type { EmailDesign } from '@imagina-base/shared';

import { canDrop, findBlock, isInnerType, isNoopDrop, type DragSource, type DropTarget } from './emailDesignOps';

/**
 * v0.1.270 — Dónde cae un bloque arrastrado sobre la vista previa del correo.
 *
 * PURO: recibe las cajas (en coordenadas del documento de la vista previa) de
 * los bloques de primer nivel y de cada columna, y la posición del puntero.
 * Devuelve el destino (primer nivel o una columna, ANTES de qué índice) y la
 * línea que se dibuja para mostrarlo. La misma regla en el lienzo y en tests.
 */
export interface Box {
    top: number;
    bottom: number;
    left: number;
    right: number;
}

export interface DropGeometry {
    /** La hoja del correo (para el ancho de la línea en el primer nivel). */
    sheet: Box;
    /** Bloques de primer nivel, en orden. */
    top: Array<{ id: string; box: Box }>;
    /** Cada columna con sus bloques, en orden. */
    columns: Array<{ parentId: string; columnIndex: number; box: Box; blocks: Array<{ id: string; box: Box }> }>;
}

export interface DropResolution {
    target: DropTarget;
    /** Línea indicadora: arriba, izquierda y ancho. */
    line: { top: number; left: number; width: number };
}

const inside = (b: Box, x: number, y: number): boolean => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
const mid = (b: Box): number => (b.top + b.bottom) / 2;

/** Índice de inserción: cuántos bloques quedan con su mitad por encima del puntero. */
function indexFor(boxes: Array<{ box: Box }>, y: number): number {
    let i = 0;
    for (const b of boxes) {
        if (mid(b.box) < y) i += 1;
        else break;
    }
    return i;
}

function lineAt(boxes: Array<{ box: Box }>, index: number, area: Box): { top: number; left: number; width: number } {
    const width = area.right - area.left;
    if (boxes.length === 0) return { top: area.top + 4, left: area.left, width };
    if (index >= boxes.length) return { top: boxes[boxes.length - 1]!.box.bottom, left: area.left, width };
    if (index === 0) return { top: boxes[0]!.box.top, left: area.left, width };
    const top = (boxes[index - 1]!.box.bottom + boxes[index]!.box.top) / 2;
    return { top, left: area.left, width };
}

export function resolveDrop(design: EmailDesign, src: DragSource, x: number, y: number, g: DropGeometry): DropResolution | null {
    const type = src.kind === 'section' ? null : src.kind === 'new' ? src.type : findBlock(design, src.id)?.type;
    if (type === undefined) return null;

    // 1) Dentro de una columna (sólo los bloques simples entran en columnas).
    if (type && isInnerType(type)) {
        const col = g.columns.find((c) => inside(c.box, x, y) && !(src.kind === 'move' && src.id === c.parentId));
        if (col) {
            const target: DropTarget = { parentId: col.parentId, columnIndex: col.columnIndex, index: indexFor(col.blocks, y) };
            if (canDrop(design, src, target)) {
                if (isNoopDrop(design, src, target)) return null;
                return { target, line: lineAt(col.blocks, target.index, col.box) };
            }
        }
    }

    // 2) Primer nivel.
    const target: DropTarget = { parentId: null, columnIndex: null, index: indexFor(g.top, y) };
    if (!canDrop(design, src, target) || isNoopDrop(design, src, target)) return null;
    return { target, line: lineAt(g.top, target.index, g.sheet) };
}

/** Hasta dónde del límite entre dos bloques aparece el «+» (px). */
export const GAP_REACH = 14;

/**
 * v0.1.524 — El punto de inserción más cercano al puntero: el borde entre dos
 * bloques (o el de arriba y el de abajo del correo). Dentro de una columna, el
 * borde de SUS bloques. Lejos de todo borde, nada (el «+» no aparece).
 */
export function nearestGap(design: EmailDesign, x: number, y: number, g: DropGeometry, reach = GAP_REACH): DropResolution | null {
    const pick = (boxes: Array<{ box: Box }>, area: Box): { index: number; line: DropResolution['line']; dist: number } | null => {
        let best: { index: number; line: DropResolution['line']; dist: number } | null = null;
        for (let index = 0; index <= boxes.length; index++) {
            const line = lineAt(boxes, index, area);
            const dist = Math.abs(line.top - y);
            if (dist <= reach && (!best || dist < best.dist)) best = { index, line, dist };
        }
        return best;
    };
    if (g.top.length === 0 || x < g.sheet.left || x > g.sheet.right) return null;
    const top = pick(g.top, g.sheet);
    const col = g.columns.find((c) => inside(c.box, x, y));
    if (col && col.blocks.length > 0) {
        const hit = pick(col.blocks, col.box);
        const target: DropTarget = { parentId: col.parentId, columnIndex: col.columnIndex, index: hit?.index ?? 0 };
        // Pegado al borde de la fila gana el primer nivel: si no, no habría cómo insertar encima o debajo de las columnas.
        if (hit && !(top && top.dist < hit.dist) && canDrop(design, { kind: 'new', type: 'text' }, target)) return { target, line: hit.line };
    }
    if (!top) return null;
    const target: DropTarget = { parentId: null, columnIndex: null, index: top.index };
    return canDrop(design, { kind: 'new', type: 'text' }, target) ? { target, line: top.line } : null;
}

/** El «+» del bloque elegido: justo debajo de él (en el celular no hay puntero que pase por encima). */
export function gapBelow(design: EmailDesign, id: string, g: DropGeometry): DropResolution | null {
    const top = g.top.findIndex((b) => b.id === id);
    if (top >= 0) {
        const target: DropTarget = { parentId: null, columnIndex: null, index: top + 1 };
        return canDrop(design, { kind: 'new', type: 'text' }, target) ? { target, line: lineAt(g.top, top + 1, g.sheet) } : null;
    }
    for (const col of g.columns) {
        const i = col.blocks.findIndex((b) => b.id === id);
        if (i < 0) continue;
        const target: DropTarget = { parentId: col.parentId, columnIndex: col.columnIndex, index: i + 1 };
        return canDrop(design, { kind: 'new', type: 'text' }, target) ? { target, line: lineAt(col.blocks, i + 1, col.box) } : null;
    }
    return null;
}
