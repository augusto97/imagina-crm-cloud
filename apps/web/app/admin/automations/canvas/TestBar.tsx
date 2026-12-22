import { RotateCcw } from 'lucide-react';

import { __, sprintf } from '@/lib/i18n';

import type { Painted, Playback } from './usePlayback';

const DOT: Record<string, string> = { ok: '#1A9A55', bad: '#D9480F', skip: '#94A3B8', wait: '#D97706', idle: '#94A3B8' };

/** Arriba del lienzo mientras se ve una prueba o una corrida: qué se ve y volver a pasarla. */
export function TestBar({ title, painted, play }: { title: string; painted: Painted; play: Playback }): JSX.Element {
    const last = painted.order[Math.min(play.at, play.total) - 1];
    const now = play.playing ? null : last ? painted.marks[last]?.text : null;
    return (
        <div className="afx-glass afx-pill" data-solid data-testid="imcrm-flow-testbar" style={{ paddingLeft: 6 }}>
            <button type="button" className="afx-ib" aria-label={__('Volver a pasarla')} title={__('Volver a pasarla')} onClick={play.replay}>
                <RotateCcw size={15} aria-hidden />
            </button>
            <span role="status" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <b style={{ fontWeight: 650 }}>{title}</b>
                {play.at < play.total ? ` · ${sprintf(__('paso %1$d de %2$d'), Math.max(1, play.at), play.total)}` : now ? ` · ${now}` : ''}
            </span>
            {play.total <= 14 && (
                <span className="afx-dots" role="group" aria-label={__('Ir a un paso')}>
                    {painted.order.map((k, i) => (
                        <button
                            key={k}
                            type="button"
                            className="afx-dot"
                            aria-label={sprintf(__('Paso %1$d: %2$s'), i + 1, painted.marks[k]?.text ?? '')}
                            title={painted.marks[k]?.text}
                            onClick={() => play.jump(i + 1)}
                            aria-current={i + 1 === play.at ? 'step' : undefined}
                            style={i < play.at ? { background: DOT[painted.marks[k]?.status ?? 'idle'] } : undefined}
                        />
                    ))}
                </span>
            )}
        </div>
    );
}
