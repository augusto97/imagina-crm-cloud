import { useCallback, useRef, useState } from 'react';

import { getBootData } from '@/lib/boot';
import type { CommentVisibility } from '@imagina-base/shared';

/**
 * v0.1.525 — Lo escrito en un comentario y todavía sin enviar.
 *
 * El comentario vivía en el estado del panel: guardar la ficha, un clic afuera,
 * Escape o cambiar de pestaña lo borraban sin decir nada. Ahora se guarda en
 * `sessionStorage` (por empresa, persona y registro) y vuelve al reabrir; se
 * borra al enviarlo o al cancelar. También recuerda para quién era: un
 * borrador interno vuelve como INTERNO.
 */
export type CommentDraftSlot = 'new' | 'email' | `reply-${number}` | `edit-${number}`;

interface Stored {
    text: string;
    audience?: CommentVisibility;
}

interface DraftState {
    key: string;
    /** `null` = nadie escribió nada (se ve el texto de partida). */
    text: string | null;
    audience: CommentVisibility;
    /** Venía de antes (no lo está escribiendo ahora). */
    restored: boolean;
}

export interface CommentDraft {
    text: string;
    setText: (next: string | ((prev: string) => string)) => void;
    /** Quién lo va a ver, tal como se dejó marcado. */
    audience: CommentVisibility;
    setAudience: (next: CommentVisibility) => void;
    restored: boolean;
    /** Se envió o se canceló. */
    clear: () => void;
}

const PREFIX = 'imcrm:comment-draft';

export function commentDraftKey(listId: number, recordId: number, slot: CommentDraftSlot): string {
    const boot = getBootData();
    return [PREFIX, boot.tenantId ?? 0, boot.user.id, listId, recordId, slot].join(':');
}

function read(key: string): DraftState {
    const empty: DraftState = { key, text: null, audience: 'internal', restored: false };
    try {
        const raw = window.sessionStorage.getItem(key);
        if (raw === null) return empty;
        const stored = JSON.parse(raw) as Partial<Stored> | null;
        if (typeof stored?.text !== 'string' || stored.text.trim() === '') return empty;
        return { key, text: stored.text, audience: stored.audience === 'client' || stored.audience === 'guest' ? stored.audience : 'internal', restored: true };
    } catch {
        return empty;
    }
}

function write(state: DraftState, initial: string): void {
    try {
        if (state.text === null || state.text.trim() === '' || state.text === initial) {
            window.sessionStorage.removeItem(state.key);
            return;
        }
        const stored: Stored = { text: state.text, ...(state.audience !== 'internal' ? { audience: state.audience } : {}) };
        window.sessionStorage.setItem(state.key, JSON.stringify(stored));
    } catch {
        // Sin sessionStorage (modo privado estricto) o lleno: queda sólo en pantalla.
    }
}

export function hasCommentDraft(listId: number, recordId: number, slot: CommentDraftSlot): boolean {
    return read(commentDraftKey(listId, recordId, slot)).text !== null;
}

/** `initial`: el texto de partida (al editar un comentario, lo que ya decía). */
export function useCommentDraft(listId: number, recordId: number, slot: CommentDraftSlot, initial = ''): CommentDraft {
    const key = commentDraftKey(listId, recordId, slot);
    const [stored, setState] = useState<DraftState>(() => read(key));
    // Otro registro en el mismo panel: su propio borrador.
    const state = stored.key === key ? stored : read(key);
    if (state !== stored) setState(state);
    const latest = useRef(state);
    latest.current = state;

    const patch = useCallback(
        (change: Partial<Pick<DraftState, 'text' | 'audience'>>): void => {
            if (latest.current.key !== key) return;
            const next: DraftState = { ...latest.current, ...change };
            latest.current = next;
            setState(next);
            write(next, initial);
        },
        [key, initial],
    );

    // Con SU clave: si se envía y mientras tanto se pasa a otro registro, no
    // borra el borrador del otro.
    const clear = useCallback((): void => {
        const empty: DraftState = { key, text: null, audience: 'internal', restored: false };
        write(empty, '');
        if (latest.current.key === key) latest.current = empty;
        setState((s) => (s.key === key ? empty : s));
    }, [key]);

    return {
        text: state.text ?? initial,
        setText: useCallback(
            (next: string | ((prev: string) => string)) => patch({ text: typeof next === 'function' ? next(latest.current.text ?? initial) : next }),
            [patch, initial],
        ),
        audience: state.audience,
        setAudience: useCallback((audience: CommentVisibility) => patch({ audience }), [patch]),
        restored: state.restored,
        clear,
    };
}
