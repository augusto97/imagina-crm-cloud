import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';

import { parseUtcDate } from '@/lib/utcDate';
import type { CommentEntity } from '@/types/comment';

/** `?comment=`: a qué comentario llevar al abrir un registro desde un aviso. */
export const COMMENT_PARAM = 'comment';

/** Un aviso sale enseguida de su comentario: más lejos que esto, es otro. */
const NOTICE_WINDOW_MS = 60_000;

/**
 * El aviso guardado no dice de QUÉ comentario habla, pero sí quién lo escribió
 * y cuándo: con eso se encuentra. (El push y el correo mandan el id.)
 */
export function commentParamForNotice(n: { actor_id: number | null; created_at: string }): string | null {
    const at = parseUtcDate(n.created_at).getTime();
    return Number.isNaN(at) ? null : `${n.actor_id ?? 0}.${at}`;
}

/** El comentario al que apunta `?comment=` (id, o «autor.momento»), o null. */
export function resolveCommentParam(param: string | null, comments: readonly CommentEntity[]): CommentEntity | null {
    if (param === null || param === '') return null;
    const [first, at] = param.split('.');
    if (at === undefined) return comments.find((c) => String(c.id) === first) ?? null;
    const moment = Number(at);
    let best: { c: CommentEntity; gap: number } | null = null;
    for (const c of comments) {
        if (String(c.user_id ?? 0) !== first) continue;
        const gap = Math.abs(moment - parseUtcDate(c.created_at).getTime());
        if (gap <= NOTICE_WINDOW_MS && (best === null || gap < best.gap)) best = { c, gap };
    }
    return best?.c ?? null;
}

/**
 * v0.1.525 — Lleva al comentario del que habla un aviso (antes la ficha abría
 * arriba del todo y en el celular quedaba varias pantallas más abajo). Devuelve
 * el comentario a resaltar: quien dibuja el hilo lo despliega si hace falta.
 */
export function useCommentFocus(comments: readonly CommentEntity[] | undefined): CommentEntity | null {
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const param = params.get(COMMENT_PARAM);
    const [focused, setFocused] = useState<CommentEntity | null>(null);

    const target = useMemo(() => (comments === undefined ? null : resolveCommentParam(param, comments)), [param, comments]);
    useEffect(() => {
        if (param === null || comments === undefined) return;
        if (target) setFocused(target);
        // Se consume: abrir otra vez el mismo aviso vuelve a llevar ahí.
        const next = new URLSearchParams(params);
        next.delete(COMMENT_PARAM);
        setParams(next, { replace: true, state: location.state });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [param, comments === undefined]);

    useEffect(() => {
        if (focused === null) return;
        // Los bloques de arriba terminan de cargar y empujan: se corrige un par
        // de veces, salvo que la persona ya se esté moviendo.
        let moved = false;
        const stop = (): void => {
            moved = true;
        };
        const go = (): void => {
            if (!moved) document.querySelector(`[data-comment-id="${focused.id}"]`)?.scrollIntoView({ block: 'center' });
        };
        const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
        for (const e of events) window.addEventListener(e, stop, { passive: true });
        const timers = [60, 500, 1200].map((ms) => window.setTimeout(go, ms));
        const done = window.setTimeout(() => setFocused(null), 4000);
        return () => {
            for (const e of events) window.removeEventListener(e, stop);
            timers.forEach((t) => window.clearTimeout(t));
            window.clearTimeout(done);
        };
    }, [focused]);

    return focused;
}

/** El resaltado del comentario al que se llegó (se va solo). */
export const FOCUSED_COMMENT_CLASS = 'imcrm-rounded-md imcrm-bg-primary/10 imcrm-ring-2 imcrm-ring-primary/40 imcrm-transition-colors';
