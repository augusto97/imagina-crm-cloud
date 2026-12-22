import {
    EMAIL_COLUMN_MAX_BLOCKS,
    EMAIL_DESIGN_MAX_BLOCKS,
    emailTextDoc,
    type EmailBlock,
    type EmailBlockType,
    type EmailDesign,
    type EmailInnerBlock,
    type EmailInnerBlockType,
} from '@imagina-base/shared';

/**
 * v0.1.265 — Operaciones PURAS del editor de correos (ADR-S34): todas
 * devuelven un diseño nuevo, así el historial de deshacer/rehacer es una pila
 * de valores. Los bloques dentro de una columna se direccionan por su `id`
 * igual que los de primer nivel (un id es único en todo el diseño).
 */

let seq = 0;
export function newBlockId(): string {
    seq = (seq + 1) % 1_000_000;
    return `b${Date.now().toString(36)}${seq.toString(36)}`;
}

export const INNER_BLOCK_TYPES: readonly EmailInnerBlockType[] = ['heading', 'text', 'button', 'image', 'divider', 'spacer'];

/** Bloque nuevo con valores por defecto razonables. */
export function makeBlock(type: EmailBlockType): EmailBlock {
    const id = newBlockId();
    switch (type) {
        case 'heading':
            return { id, type, text: 'Título', level: 2, align: 'left' };
        case 'text':
            return { id, type, doc: emailTextDoc('Escribe aquí tu mensaje.'), align: 'left', size: 'md' };
        case 'button':
            return { id, type, label: 'Ver más', url: 'https://', align: 'center', full_width: false };
        case 'image':
            return { id, type, src: '', alt: '', width: 100, align: 'center', link: '', bleed: false };
        case 'divider':
            return { id, type, thickness: 1 };
        case 'spacer':
            return { id, type, height: 24 };
        case 'fields':
            return { id, type, title: '', slugs: [], layout: 'table' };
        case 'signature':
            return { id, type };
        case 'html':
            return { id, type, html: '' };
        case 'columns':
            return {
                id,
                type,
                columns: [
                    { blocks: [makeInner('heading'), makeInner('text')] },
                    { blocks: [makeInner('heading'), makeInner('text')] },
                ],
            };
    }
}

export function makeInner(type: EmailInnerBlockType): EmailInnerBlock {
    const b = makeBlock(type);
    if (b.type === 'heading') return { ...b, level: 3 };
    return b as EmailInnerBlock;
}

/** Copia profunda con ids nuevos (duplicar). */
function cloneWithIds<T extends EmailBlock | EmailInnerBlock>(b: T): T {
    const copy = JSON.parse(JSON.stringify(b)) as T;
    copy.id = newBlockId();
    if (copy.type === 'columns') {
        for (const c of copy.columns) c.blocks = c.blocks.map((x) => cloneWithIds(x));
    }
    return copy;
}

export interface BlockLocation {
    /** null = primer nivel. */
    parentId: string | null;
    columnIndex: number | null;
    index: number;
}

export function locate(design: EmailDesign, id: string): BlockLocation | null {
    const top = design.blocks.findIndex((b) => b.id === id);
    if (top >= 0) return { parentId: null, columnIndex: null, index: top };
    for (const b of design.blocks) {
        if (b.type !== 'columns') continue;
        for (let ci = 0; ci < b.columns.length; ci++) {
            const idx = b.columns[ci]!.blocks.findIndex((x) => x.id === id);
            if (idx >= 0) return { parentId: b.id, columnIndex: ci, index: idx };
        }
    }
    return null;
}

export function findBlock(design: EmailDesign, id: string | null): EmailBlock | EmailInnerBlock | null {
    if (!id) return null;
    for (const b of design.blocks) {
        if (b.id === id) return b;
        if (b.type === 'columns') {
            for (const c of b.columns) {
                const hit = c.blocks.find((x) => x.id === id);
                if (hit) return hit;
            }
        }
    }
    return null;
}

/** Aplica `fn` a la lista que contiene el bloque `id` (primer nivel o columna). */
function withContainer(
    design: EmailDesign,
    id: string,
    fn: (list: Array<EmailBlock | EmailInnerBlock>, index: number) => Array<EmailBlock | EmailInnerBlock>,
): EmailDesign {
    const loc = locate(design, id);
    if (!loc) return design;
    if (loc.parentId === null) {
        return { ...design, blocks: fn([...design.blocks], loc.index) as EmailBlock[] };
    }
    return {
        ...design,
        blocks: design.blocks.map((b) => {
            if (b.id !== loc.parentId || b.type !== 'columns') return b;
            return {
                ...b,
                columns: b.columns.map((c, ci) =>
                    ci === loc.columnIndex ? { blocks: fn([...c.blocks], loc.index) as EmailInnerBlock[] } : c,
                ),
            };
        }),
    };
}

export function updateBlock(design: EmailDesign, id: string, patch: Partial<EmailBlock> | Partial<EmailInnerBlock>): EmailDesign {
    return withContainer(design, id, (list, i) => {
        list[i] = { ...list[i]!, ...patch } as EmailBlock;
        return list;
    });
}

export function removeBlock(design: EmailDesign, id: string): EmailDesign {
    return withContainer(design, id, (list, i) => {
        list.splice(i, 1);
        return list;
    });
}

export function moveBlock(design: EmailDesign, id: string, delta: -1 | 1): EmailDesign {
    return withContainer(design, id, (list, i) => {
        const j = i + delta;
        if (j < 0 || j >= list.length) return list;
        const [b] = list.splice(i, 1);
        list.splice(j, 0, b!);
        return list;
    });
}

export function duplicateBlock(design: EmailDesign, id: string): { design: EmailDesign; newId: string | null } {
    let newId: string | null = null;
    const next = withContainer(design, id, (list, i) => {
        const copy = cloneWithIds(list[i]!);
        newId = copy.id;
        list.splice(i + 1, 0, copy);
        return list;
    });
    return { design: next, newId };
}

/**
 * Inserta un bloque. Con `afterId`: después de ese bloque (dentro de su misma
 * columna si es interno y el tipo cabe en una columna; si no, después de la
 * fila de columnas). Sin `afterId`: al final.
 */
export function insertBlock(design: EmailDesign, block: EmailBlock, afterId: string | null): EmailDesign {
    if (afterId) {
        const loc = locate(design, afterId);
        if (loc && loc.parentId !== null) {
            if ((INNER_BLOCK_TYPES as readonly string[]).includes(block.type)) {
                return withContainer(design, afterId, (list, i) => {
                    list.splice(i + 1, 0, block as EmailInnerBlock);
                    return list;
                });
            }
            return insertBlock(design, block, loc.parentId);
        }
        if (loc) {
            const blocks = [...design.blocks];
            blocks.splice(loc.index + 1, 0, block);
            return { ...design, blocks };
        }
    }
    return { ...design, blocks: [...design.blocks, block] };
}

/** Agrega un bloque al final de una columna. */
export function appendToColumn(design: EmailDesign, columnsId: string, columnIndex: number, block: EmailInnerBlock): EmailDesign {
    return {
        ...design,
        blocks: design.blocks.map((b) =>
            b.id === columnsId && b.type === 'columns'
                ? {
                      ...b,
                      columns: b.columns.map((c, ci) => (ci === columnIndex ? { blocks: [...c.blocks, block] } : c)),
                  }
                : b,
        ),
    };
}

/** Cambia la cantidad de columnas (2 o 3) conservando el contenido. */
export function setColumnCount(design: EmailDesign, columnsId: string, count: 2 | 3): EmailDesign {
    return {
        ...design,
        blocks: design.blocks.map((b) => {
            if (b.id !== columnsId || b.type !== 'columns') return b;
            if (count === b.columns.length) return b;
            if (count > b.columns.length) return { ...b, columns: [...b.columns, { blocks: [makeInner('text')] }] };
            const kept = b.columns.slice(0, count);
            const extra = b.columns.slice(count).flatMap((c) => c.blocks);
            kept[count - 1] = { blocks: [...kept[count - 1]!.blocks, ...extra] };
            return { ...b, columns: kept };
        }),
    };
}

// ---------------------------------------------------------------------------
// v0.1.270 — Arrastrar y soltar
// ---------------------------------------------------------------------------

/** Dónde cae un bloque: en el primer nivel o en una columna, ANTES de `index`. */
export interface DropTarget {
    /** null = primer nivel; si no, el id del bloque de columnas. */
    parentId: string | null;
    columnIndex: number | null;
    index: number;
}

export type DragSource =
    | { kind: 'new'; type: EmailBlockType }
    | { kind: 'move'; id: string }
    /** v0.1.524 — una sección lista: varios bloques que entran juntos (`count`). */
    | { kind: 'section'; key: string; count: number };

export function isInnerType(type: EmailBlockType): type is EmailInnerBlockType {
    return (INNER_BLOCK_TYPES as readonly string[]).includes(type);
}

function sourceType(design: EmailDesign, src: DragSource): EmailBlockType | null {
    if (src.kind === 'section') return null;
    return src.kind === 'new' ? src.type : (findBlock(design, src.id)?.type ?? null);
}

/** ¿Se puede soltar ahí? (columnas sólo aceptan bloques simples; topes de cantidad). */
export function canDrop(design: EmailDesign, src: DragSource, target: DropTarget): boolean {
    // Una sección va siempre en el primer nivel (puede traer columnas).
    if (src.kind === 'section') return target.parentId === null && design.blocks.length + src.count <= EMAIL_DESIGN_MAX_BLOCKS;
    const type = sourceType(design, src);
    if (!type) return false;
    const from = src.kind === 'move' ? locate(design, src.id) : null;
    if (target.parentId === null) {
        const sameList = from !== null && from.parentId === null;
        return sameList || design.blocks.length < EMAIL_DESIGN_MAX_BLOCKS;
    }
    if (!isInnerType(type)) return false;
    if (src.kind === 'move' && src.id === target.parentId) return false;
    const cols = design.blocks.find((b) => b.id === target.parentId);
    if (!cols || cols.type !== 'columns') return false;
    const col = cols.columns[target.columnIndex ?? -1];
    if (!col) return false;
    const sameCol = from !== null && from.parentId === target.parentId && from.columnIndex === target.columnIndex;
    return sameCol || col.blocks.length < EMAIL_COLUMN_MAX_BLOCKS;
}

/** ¿Soltar ahí deja todo igual? (el mismo lugar o justo debajo de sí mismo). */
export function isNoopDrop(design: EmailDesign, src: DragSource, target: DropTarget): boolean {
    if (src.kind !== 'move') return false;
    const from = locate(design, src.id);
    if (!from) return true;
    return (
        from.parentId === target.parentId &&
        from.columnIndex === target.columnIndex &&
        (target.index === from.index || target.index === from.index + 1)
    );
}

function insertIn(design: EmailDesign, block: EmailBlock | EmailInnerBlock, target: DropTarget): EmailDesign {
    if (target.parentId === null) {
        const blocks = [...design.blocks];
        blocks.splice(Math.max(0, Math.min(target.index, blocks.length)), 0, block as EmailBlock);
        return { ...design, blocks };
    }
    return {
        ...design,
        blocks: design.blocks.map((b) => {
            if (b.id !== target.parentId || b.type !== 'columns') return b;
            return {
                ...b,
                columns: b.columns.map((c, ci) => {
                    if (ci !== target.columnIndex) return c;
                    const list = [...c.blocks];
                    list.splice(Math.max(0, Math.min(target.index, list.length)), 0, block as EmailInnerBlock);
                    return { blocks: list };
                }),
            };
        }),
    };
}

/** Bloque nuevo en el lugar exacto (dentro de una columna, con títulos chicos). */
export function insertAt(design: EmailDesign, type: EmailBlockType, target: DropTarget): { design: EmailDesign; id: string | null } {
    if (!canDrop(design, { kind: 'new', type }, target)) return { design, id: null };
    const block = target.parentId === null ? makeBlock(type) : makeInner(type as EmailInnerBlockType);
    return { design: insertIn(design, block, target), id: block.id };
}

/** v0.1.524 — Varios bloques juntos (una sección lista) en el lugar exacto: un solo paso de deshacer. */
export function insertBlocksAt(design: EmailDesign, blocks: EmailBlock[], target: DropTarget): { design: EmailDesign; id: string | null } {
    if (blocks.length === 0 || !canDrop(design, { kind: 'section', key: '', count: blocks.length }, target)) return { design, id: null };
    const next = [...design.blocks];
    next.splice(Math.max(0, Math.min(target.index, next.length)), 0, ...blocks);
    return { design: { ...design, blocks: next }, id: blocks[0]!.id };
}

/** Dónde entra algo nuevo con un clic: debajo del bloque elegido (o de su fila de columnas) o al final. */
export function targetAfter(design: EmailDesign, id: string | null, type: EmailBlockType | null): DropTarget {
    const loc = id ? locate(design, id) : null;
    if (loc && loc.parentId !== null) {
        if (type && isInnerType(type)) return { parentId: loc.parentId, columnIndex: loc.columnIndex, index: loc.index + 1 };
        const row = locate(design, loc.parentId);
        return { parentId: null, columnIndex: null, index: (row?.index ?? design.blocks.length - 1) + 1 };
    }
    return { parentId: null, columnIndex: null, index: loc ? loc.index + 1 : design.blocks.length };
}

/**
 * Mueve un bloque existente. El índice del destino se cuenta sobre la lista
 * ORIGINAL (como lo marca la línea al arrastrar): si sale de la misma lista y
 * estaba antes del destino, el destino corre uno.
 */
export function moveTo(design: EmailDesign, id: string, target: DropTarget): EmailDesign {
    const src: DragSource = { kind: 'move', id };
    if (!canDrop(design, src, target) || isNoopDrop(design, src, target)) return design;
    const from = locate(design, id);
    const block = findBlock(design, id);
    if (!from || !block) return design;
    let index = target.index;
    if (from.parentId === target.parentId && from.columnIndex === target.columnIndex && from.index < index) index -= 1;
    let moved: EmailBlock | EmailInnerBlock = block;
    // Un título que entra a una columna conserva su tamaño; uno que sale
    // también. Lo único que cambia es dónde está.
    if (target.parentId !== null && moved.type === 'image' && moved.bleed) moved = { ...moved, bleed: false };
    return insertIn(removeBlock(design, id), moved, { ...target, index });
}

/** Nombre humano de cada tipo de bloque. */
export const EMAIL_BLOCK_LABELS: Record<EmailBlockType, string> = {
    heading: 'Título',
    text: 'Texto',
    button: 'Botón',
    image: 'Imagen',
    divider: 'Separador',
    spacer: 'Espacio',
    fields: 'Datos del registro',
    signature: 'Firma',
    html: 'HTML propio',
    columns: 'Columnas',
};

export const EMAIL_BLOCK_HINTS: Record<EmailBlockType, string> = {
    heading: 'Un título grande o un subtítulo.',
    text: 'Párrafos con negrita, enlaces, listas y colores.',
    button: 'Un botón que abre un enlace (pagar, ver, confirmar).',
    image: 'Un logo, una foto o un banner.',
    divider: 'Una línea fina para separar secciones.',
    spacer: 'Aire entre bloques.',
    fields: 'Los campos del registro en una tabla ordenada.',
    signature: 'Tu firma, donde quieras ubicarla.',
    html: 'Pega tu propio HTML (para expertos).',
    columns: 'Dos o tres columnas que se apilan en el celular.',
};
