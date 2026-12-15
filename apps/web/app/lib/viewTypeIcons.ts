import { Calendar, Columns3, GanttChart, Gauge, LayoutGrid, Table, type LucideIcon } from 'lucide-react';

/**
 * Icono por tipo de vista (tabla / kanban / calendario / tarjetas). Es el
 * mismo vocabulario que usan las pestañas de vistas de la lista; aquí lo
 * comparten superficies que sólo muestran un resumen (galería de plantillas).
 */
export function viewTypeIcon(type: string): LucideIcon {
    switch (type) {
        case 'kanban':
            return Columns3;
        case 'calendar':
            return Calendar;
        case 'cards':
            return LayoutGrid;
        case 'gantt':
            return GanttChart;
        case 'workload':
            return Gauge;
        default:
            return Table;
    }
}

/**
 * v0.1.503 (K13) — El color de cada tipo de vista, como en ClickUp: tabla
 * verde, tablero azul, calendario naranja, tarjetas violeta, Gantt rojo y
 * carga verde azulado. Clase de texto para el ícono de la pestaña.
 */
export function viewTypeColorClass(type: string, spreadsheet = false): string {
    switch (type) {
        case 'kanban':
            return 'imcrm-text-blue-600 dark:imcrm-text-blue-400';
        case 'calendar':
            return 'imcrm-text-orange-500 dark:imcrm-text-orange-400';
        case 'cards':
            return 'imcrm-text-violet-600 dark:imcrm-text-violet-400';
        case 'gantt':
            return 'imcrm-text-rose-600 dark:imcrm-text-rose-400';
        case 'workload':
            return 'imcrm-text-teal-600 dark:imcrm-text-teal-400';
        default:
            return spreadsheet ? 'imcrm-text-lime-600 dark:imcrm-text-lime-400' : 'imcrm-text-emerald-600 dark:imcrm-text-emerald-400';
    }
}
