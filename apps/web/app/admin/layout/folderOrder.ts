import type { ListGroup } from '@/types/list';

/** v0.1.477 — Una carpeta que cambia de lugar y su `position` nueva. */
export interface FolderPositionChange {
    id: number;
    position: number;
}

/**
 * Lo que cambia al llevar la carpeta `moved` antes o después de `target`:
 * el orden nuevo es 0, 1, 2… y sólo van las que no estaban ya en su número.
 * `ordered` viene en el orden que se ve (position y, a igual, id).
 */
export function folderOrderChanges(
    ordered: ReadonlyArray<Pick<ListGroup, 'id' | 'position'>>,
    moved: number,
    target: number,
    place: 'before' | 'after',
): FolderPositionChange[] {
    if (moved === target) return [];
    const item = ordered.find((g) => g.id === moved);
    if (!item) return [];
    const rest = ordered.filter((g) => g.id !== moved);
    const at = rest.findIndex((g) => g.id === target);
    if (at < 0) return [];
    rest.splice(place === 'before' ? at : at + 1, 0, item);
    return rest.flatMap((g, position) => (g.position === position ? [] : [{ id: g.id, position }]));
}
