import { useCallback, useEffect, useMemo, useState } from 'react';

import { useMediaQuery } from '@/hooks/useMediaQuery';

import type { StepMark } from './pieces';

export interface Painted {
    marks: Record<string, StepMark>;
    /** Los pasos en el orden en que se pasó. */
    order: string[];
}

export interface Playback {
    /** Lo que ya se ve (los pasos a los que llegó); `null` = no hay nada que pintar. */
    marks: Record<string, StepMark> | null;
    runningKey: string | null;
    /** Cuántos pasos se mostraron. */
    at: number;
    total: number;
    playing: boolean;
    replay: () => void;
    /** Ir a un paso (los puntos de la barra). */
    jump: (n: number) => void;
}

const STEP_MS = 420;

/** Recorre un resultado paso a paso sobre el flujo. Con «menos movimiento», de una vez. */
export function usePlayback(painted: Painted | null, animate: boolean): Playback {
    const calm = useMediaQuery('(prefers-reduced-motion: reduce)');
    const total = painted?.order.length ?? 0;
    const [at, setAt] = useState(0);
    const [playing, setPlaying] = useState(false);

    useEffect(() => {
        const go = painted !== null && animate && !calm;
        setAt(go ? 0 : (painted?.order.length ?? 0));
        setPlaying(go);
    }, [painted, animate, calm]);

    useEffect(() => {
        if (!playing) return;
        if (at >= total) {
            setPlaying(false);
            return;
        }
        const t = window.setTimeout(() => setAt((n) => n + 1), STEP_MS);
        return () => window.clearTimeout(t);
    }, [playing, at, total]);

    const marks = useMemo(() => {
        if (!painted) return null;
        if (at >= painted.order.length) return painted.marks;
        const out: Record<string, StepMark> = {};
        for (const k of painted.order.slice(0, at)) if (painted.marks[k]) out[k] = painted.marks[k]!;
        return out;
    }, [painted, at]);

    const replay = useCallback(() => {
        setAt(0);
        setPlaying(true);
    }, []);
    const jump = useCallback((n: number) => {
        setPlaying(false);
        setAt(n);
    }, []);

    return { marks, runningKey: playing && painted ? (painted.order[at] ?? null) : null, at, total, playing, replay, jump };
}
