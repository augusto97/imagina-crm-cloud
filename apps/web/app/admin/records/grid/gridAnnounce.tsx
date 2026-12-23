import { useId } from 'react';
import { isDataField } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import type { RecordEntity } from '@/types/record';

import type { GridColumn } from './columns';
import type { GridController } from './useGridController';

interface GridAnnounce {
    gridId: string;
    /** Para el contenedor que tiene el foco. */
    gridProps: {
        role: 'grid';
        'aria-describedby': string;
        'aria-multiselectable': true;
        'aria-activedescendant': string | undefined;
        'aria-colcount': number;
        'aria-rowcount': number;
    };
    /** Los textos que se leen; van dentro del contenedor. */
    texts: JSX.Element;
}

/** `aria-colindex` de una columna: la 1 es la casilla de la fila. */
export const ariaColIndex = (col: number): number => col + 2;

/** Lo que lleva la celda activa (sólo ella): su nombre es el de la columna más lo que dice. */
export function activeCellAria(gridId: string, recordId: number, columnId: string): { id: string; 'aria-labelledby': string } {
    const id = `${gridId}-${recordId}-${columnId}`;
    return { id, 'aria-labelledby': `${gridId}-col ${id}` };
}

/**
 * v0.1.525 — Lo que oye un lector de pantalla en la tabla (plana y agrupada):
 * el foco vive en el contenedor y `aria-activedescendant` señala la celda
 * activa, con el nombre de su columna (la cabecera es OTRA tabla, así que no lo
 * toma sola). Sólo la celda activa lleva id: con 60 columnas, el resto no
 * cuesta nada. Como no todas las filas ni todas las columnas están dibujadas,
 * la tabla dice cuántas hay (`aria-rowcount`, `aria-colcount`) y cada una, cuál es.
 */
export function useGridAnnounce(
    grid: Pick<GridController, 'active'>,
    rows: readonly RecordEntity[],
    columns: readonly GridColumn[],
    rowCount: number,
): GridAnnounce {
    const gridId = useId();
    const { active } = grid;
    const record = active ? rows[active.row] : undefined;
    const column = active ? columns[active.col] : undefined;
    const activeId = record && column ? activeCellAria(gridId, record.id, column.id).id : undefined;
    const value = column?.field ? record?.fields[column.field.slug] : undefined;
    // Sólo lo que vive en el registro: una fecha de creación o un cálculo se ven aunque aquí no estén.
    const empty = column?.field != null && isDataField(column.field.type)
        && (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0));
    return {
        gridProps: {
            role: 'grid',
            'aria-describedby': `${gridId}-help`,
            'aria-multiselectable': true,
            'aria-activedescendant': activeId,
            'aria-colcount': columns.length + 1,
            'aria-rowcount': rowCount,
        },
        gridId,
        texts: (
            <>
                <span id={`${gridId}-help`} hidden>
                    {__('Usa las flechas para moverte entre celdas, Enter para editar, Mayús con las flechas para elegir un rango, Mayús con Espacio para marcar la fila, y Escape y luego Tab para salir de la tabla.')}
                </span>
                <span id={`${gridId}-col`} hidden>
                    {column?.label}
                    {empty && `, ${__('vacío')}`}
                </span>
            </>
        ),
    };
}
