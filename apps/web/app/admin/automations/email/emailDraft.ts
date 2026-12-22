import type { EmailDesign } from '@imagina-base/shared';

/**
 * v0.1.524 — Lo que se edita en el editor de correos: el diseño y, sobre él,
 * el asunto y el texto de vista previa. Los tres comparten el MISMO deshacer
 * (cambiar el asunto y volver atrás no puede dejar el diseño a medias).
 * PURO: la pila es de valores; escribir seguido en el mismo control es un paso.
 */
export interface EmailHeader {
    subject: string;
    preheader: string;
}

export interface EmailDraft extends EmailHeader {
    design: EmailDesign;
}

export interface DraftHistory {
    past: EmailDraft[];
    present: EmailDraft;
    future: EmailDraft[];
    /** Clave del último cambio: tipeos seguidos del mismo control = un paso. */
    lastKey: string | null;
    lastAt: number;
}

const MAX_STEPS = 80;
/** Pausa que separa un paso del siguiente al escribir en el mismo control. */
export const TYPING_PAUSE_MS = 900;

export function startDraft(present: EmailDraft): DraftHistory {
    return { past: [], present, future: [], lastKey: null, lastAt: 0 };
}

export function commitDraft(h: DraftHistory, patch: (d: EmailDraft) => EmailDraft, key: string | null, now: number): DraftHistory {
    const next = patch(h.present);
    if (next === h.present || (next.design === h.present.design && next.subject === h.present.subject && next.preheader === h.present.preheader)) return h;
    const merge = key !== null && key === h.lastKey && now - h.lastAt < TYPING_PAUSE_MS;
    return {
        past: merge ? h.past : [...h.past, h.present].slice(-MAX_STEPS),
        present: next,
        future: [],
        lastKey: key,
        lastAt: now,
    };
}

export function undoDraft(h: DraftHistory): DraftHistory {
    const prev = h.past[h.past.length - 1];
    if (!prev) return h;
    return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
}

export function redoDraft(h: DraftHistory): DraftHistory {
    const next = h.future[0];
    if (!next) return h;
    return { past: [...h.past, h.present], present: next, future: h.future.slice(1), lastKey: null, lastAt: 0 };
}

/** ¿Hay algo que se perdería al cerrar sin aplicar? */
export function draftIsDirty(h: DraftHistory): boolean {
    return h.past.length > 0;
}
