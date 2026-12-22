import { Check, UserRound, type LucideIcon } from 'lucide-react';

import { IntegrationLogo } from '@/cloud/components/IntegrationLogo';
import type { ActionMeta, ActionSpec } from '@/types/automation';

import { actionMetaFor } from '../automationMeta';
import type { StepPreview, Tone } from './stepPreview';

/** El resultado de un paso en «Probar» o en una corrida del historial. */
export interface StepMark {
    status: 'ok' | 'bad' | 'skip' | 'wait' | 'idle';
    text: string;
    /** El camino que tomó (`then`, `case1`, `each`, `fail`…): sólo ése se enciende. */
    branch?: string;
}

/** La app conectada de un paso (su logo va en vez del ícono). */
export function connectorKeyOf(spec: ActionSpec | null, catalog: ActionMeta[]): string | null {
    if (spec?.type !== 'connector_action') return null;
    const id = Number(spec.config.connection_id);
    return catalog.find((a) => a.connector?.connection_id === id)?.connector?.integration_key ?? null;
}

export function StepTile({ tone, icon: Icon, logo, size = 40 }: { tone: Tone; icon: LucideIcon; logo?: string | null; size?: 26 | 34 | 40 | 44 }): JSX.Element {
    if (logo) {
        return (
            <span className="afx-tile" data-logo="true" data-size={size} aria-hidden>
                <IntegrationLogo integrationKey={logo} size={Math.round(size * 0.68)} />
            </span>
        );
    }
    return (
        <span className="afx-tile afx-fill" data-tone={tone} data-size={size} aria-hidden>
            <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2} />
        </span>
    );
}

export function iconOf(spec: ActionSpec): LucideIcon {
    return actionMetaFor(spec.type).icon;
}

/** Los datos del paso: a quién, qué campo, a qué valor… */
export function PreviewBody({ preview }: { preview: StepPreview }): JSX.Element | null {
    if (preview.dates) {
        return (
            <div className="afx-pv">
                <span className="afx-dates">
                    <span>{preview.dates.from}</span>
                    <i aria-hidden />
                    {preview.dates.mid && (
                        <>
                            <span>{preview.dates.mid}</span>
                            <i aria-hidden />
                        </>
                    )}
                    <span>{preview.dates.to}</span>
                </span>
            </div>
        );
    }
    if (preview.rows.length === 0) return null;
    return (
        <div className="afx-pv">
            {preview.mark && <span className="afx-mark" aria-hidden>{preview.mark === 'person' ? <UserRound size={17} /> : <Check size={17} />}</span>}
            <span className="afx-rows">
                {preview.rows.map((row, i) => (
                    <span key={i} className="afx-rw" title={row.reduce((n, p) => n + p.t.length, 0) > 36 ? row.map((p) => p.t).join(' ') : undefined}>
                        {row.map((p, j) => (
                            <span key={j} data-c={p.c} data-tight={/^[,.;:!?)]/.test(p.t) || undefined}>
                                {p.t}
                            </span>
                        ))}
                    </span>
                ))}
            </span>
        </div>
    );
}

export function StatusGlyph({ status }: { status: StepMark['status'] }): JSX.Element {
    if (status === 'ok') return <Check size={14} strokeWidth={3} aria-hidden />;
    return <span aria-hidden>{status === 'bad' ? '!' : status === 'wait' ? '…' : '–'}</span>;
}
