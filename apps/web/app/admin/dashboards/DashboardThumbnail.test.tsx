// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WidgetSpec } from '@/types/dashboard';

import { DashboardThumbnail } from './DashboardThumbnail';

const w = (id: string, type: WidgetSpec['type'], x: number, y: number, width: number, h: number, config: WidgetSpec['config'] = {}): WidgetSpec => ({
    id,
    type,
    list_id: type === 'heading' ? 0 : 1,
    title: id,
    config,
    layout: { x, y, w: width, h },
});

describe('v0.1.481 — miniatura del tablero (ADR-S116)', () => {
    it('cada widget en su lugar de la grilla, a escala de la fila más baja', () => {
        const { container } = render(
            <DashboardThumbnail
                widgets={[w('t', 'heading', 0, 0, 12, 1), w('k', 'kpi', 0, 1, 3, 2), w('f', 'funnel', 0, 3, 6, 4), w('p', 'chart_pie', 6, 3, 6, 4, { pie_style: 'bar' })]}
            />,
        );
        const boxes = [...container.querySelectorAll<HTMLElement>('[data-testid="imcrm-dashboard-thumbnail"] > div > div')];
        expect(boxes).toHaveLength(4);
        // 7 filas en total: el embudo arranca en la fila 3 y mide 4.
        expect(boxes[2]!.style.top).toBe(`${(3 / 7) * 100}%`);
        expect(boxes[2]!.style.width).toBe('50%');
        expect(boxes[3]!.style.left).toBe('50%');
    });

    it('un tablero largo se recorta en 11 filas; uno vacío muestra el marco punteado', () => {
        const { container } = render(<DashboardThumbnail widgets={[w('a', 'kpi', 0, 0, 3, 2), w('b', 'table', 0, 20, 12, 5)]} />);
        // La tabla de la fila 20 queda fuera del recorte.
        expect(container.querySelectorAll('[data-testid="imcrm-dashboard-thumbnail"] > div > div')).toHaveLength(1);
        const empty = render(<DashboardThumbnail widgets={[]} />);
        expect(empty.container.querySelector('.imcrm-border-dashed')).not.toBeNull();
    });
});
