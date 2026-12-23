import { useId } from 'react';
import { isDataField } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import type { RecordEntity } from '@/types/record';

import type { GridColumnRef } from './gridPlan';
import { rectContains } from './selection';
import type { GridController } from './useGridController';

interface CellAria {
    id?: string;
    'aria-labelledby'?: string;
    'aria-selected'?: true;
}

interface GridAnnounce {
    /** Para el contenedor que tiene el foco. */
    gridProps: { role: 'grid'; 'aria-describedby': string; 'aria-multiselectable': true; 'aria-activedescendant': string | undefined };
    /** Para cada celda (además de su `role`). */
    cellAria: (row: number, col: number) => CellAria;
    /** Los textos que se leen; van dentro del contenedor. */
    texts: JSX.Element;
}

/**
 * v0.1.525 — Lo que oye un lector de pantalla en la tabla (plana y agrupada):
 * el foco vive en el contenedor y `aria-activedescendant` señala la celda
 * activa, con el nombre de su columna (la cabecera es OTRA tabla, así que no lo
 * toma sola). Sólo la celda activa lleva id: con 60 columnas, el resto no
 * cuesta nada.
 */
export function useGridAnnounce(grid: Pick<GridController, 'active' | 'rect'>, rows: readonly RecordEntity[], columns: readonly GridColumnRef[]): GridAnnounce {
    const gridId = useId();
    const { active, rect } = grid;
    const record = active ? rows[active.row] : undefined;
    const column = active ? columns[active.col] : undefined;
    const activeId = record && column ? `${gridId}-${record.id}-${column.id}` : undefined;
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
        },
        cellAria: (row, col) => ({
            ...(activeId && active?.row === row && active.col === col ? { id: activeId, 'aria-labelledby': `${gridId}-col ${activeId}` } : {}),
            ...(rect !== null && rectContains(rect, row, col) ? { 'aria-selected': true as const } : {}),
        }),
        texts: (
            <>
                <span id={`${gridId}-help`} hidden>
                    {__('Usa las flechas para moverte entre celdas, Enter para editar, Mayús con las flechas para elegir un rango, Mayús con Espacio para marcar la fila, y Escape y luego Tab para salir de la tabla.')}
                </span>
                <span id={`${gridId}-col`} hidden>
                    {column?.field?.label}
                    {empty && `, ${__('vacío')}`}
                </span>
            </>
        ),
    };
}
