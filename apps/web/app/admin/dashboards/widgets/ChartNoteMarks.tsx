import type { PlacedChartNote } from '@imagina-base/shared';

/**
 * v0.1.487 (ADR-S117, fase 4) — Las notas sobre una tendencia: una línea
 * punteada en el período y el texto arriba (en dos alturas si quedan cerca),
 * con un borde del color de la tarjeta para que se lea sobre la curva.
 */
export function ChartNoteMarks({
    notes,
    xAt,
    top,
    bottom,
    width,
}: {
    notes: readonly PlacedChartNote[];
    xAt: (index: number) => number;
    top: number;
    bottom: number;
    width: number;
}): JSX.Element | null {
    if (notes.length === 0) return null;
    let lastX = -Infinity;
    let row = 0;
    return (
        <g data-testid="imcrm-chart-notes" pointerEvents="none">
            {notes.map((n) => {
                const x = xAt(n.index);
                row = x - lastX < 130 ? (row + 1) % 2 : 0;
                lastX = x;
                const y = top + 8 + row * 13;
                const end = x > width - 110;
                const label = n.text.length > 34 ? `${n.text.slice(0, 33)}…` : n.text;
                return (
                    <g key={n.index} data-testid="imcrm-chart-note">
                        <line x1={x} x2={x} y1={y - 3} y2={bottom} stroke="hsl(var(--imcrm-foreground))" strokeOpacity={0.4} strokeDasharray="3 3" />
                        <circle cx={x} cy={y - 3} r={2.5} className="imcrm-fill-foreground" />
                        <text
                            x={end ? x - 6 : x + 6}
                            y={y}
                            textAnchor={end ? 'end' : 'start'}
                            className="imcrm-fill-foreground"
                            style={{ fontSize: 10.5, fontWeight: 600, paintOrder: 'stroke', stroke: 'hsl(var(--imcrm-card))', strokeWidth: 3, strokeLinejoin: 'round' }}
                        >
                            {label}
                        </text>
                    </g>
                );
            })}
        </g>
    );
}
