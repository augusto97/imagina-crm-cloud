import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { PRESENCE_DESCRIPTION, type PresenceEdit, type PresencePerson, type PresenceTarget } from '@imagina-base/shared';

import { PresenceAvatars } from '@/admin/presence/PresenceAvatars';
import { usePresence } from '@/lib/presence/usePresence';
import type { FieldEntity } from '@/types/field';

/** Sin tocar nada este rato, ya no se dice que se está editando (el foco quedó olvidado ahí). */
const IDLE_MS = 3 * 60_000;
/** Pasar de un control a otro del mismo campo no es dejar de editarlo. */
const BLUR_MS = 200;

interface RecordPresenceCtx {
    target: PresenceTarget | null;
    people: readonly PresencePerson[];
    fields: readonly FieldEntity[];
    /** Se está escribiendo en este campo (foco). */
    start: (edit: PresenceEdit) => void;
    stop: (edit: PresenceEdit) => void;
    /** Cambios sin guardar de una parte de la ficha. */
    setPending: (source: string, edits: readonly PresenceEdit[]) => void;
}

const Ctx = createContext<RecordPresenceCtx | null>(null);

/**
 * ADR-S128 — La presencia de un registro abierto. Envuelve la ficha (página o
 * ventana, simple o diseñada): junta en qué campo se está escribiendo con lo
 * que quedó sin guardar, lo cuenta, y le da a cada parte quién más está.
 * Fuera de aquí (el portal, el alta, la vista previa) los campos no hacen nada.
 */
export function RecordPresence({
    listId,
    recordId,
    fields,
    children,
}: {
    listId: number | undefined;
    recordId: number | undefined;
    fields: readonly FieldEntity[];
    children: ReactNode;
}): JSX.Element {
    const [writing, setWriting] = useState<PresenceEdit | null>(null);
    const [pending, setPendingState] = useState<Readonly<Record<string, readonly PresenceEdit[]>>>({});
    const [idle, setIdle] = useState(false);
    const blurTimer = useRef<number | undefined>(undefined);

    const start = useCallback((edit: PresenceEdit) => {
        window.clearTimeout(blurTimer.current);
        setWriting(edit);
    }, []);
    const stop = useCallback((edit: PresenceEdit) => {
        window.clearTimeout(blurTimer.current);
        blurTimer.current = window.setTimeout(() => setWriting((w) => (w === edit ? null : w)), BLUR_MS);
    }, []);
    useEffect(() => () => window.clearTimeout(blurTimer.current), []);
    const setPending = useCallback((source: string, edits: readonly PresenceEdit[]) => {
        setPendingState((p) => {
            if (edits.length > 0) return { ...p, [source]: edits };
            if (!(source in p)) return p;
            const { [source]: _gone, ...rest } = p;
            return rest;
        });
    }, []);

    const isWriting = writing !== null;
    useEffect(() => {
        if (!isWriting) return;
        let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
        const active = (): void => {
            window.clearTimeout(timer);
            setIdle(false);
            timer = window.setTimeout(() => setIdle(true), IDLE_MS);
        };
        const events = ['keydown', 'pointerdown', 'input'] as const;
        for (const e of events) window.addEventListener(e, active, true);
        return () => {
            window.clearTimeout(timer);
            setIdle(false);
            for (const e of events) window.removeEventListener(e, active, true);
        };
    }, [isWriting]);

    const target = useMemo<PresenceTarget | null>(
        () => (listId && recordId ? { type: 'record', list_id: listId, record_id: recordId } : null),
        [listId, recordId],
    );
    const editing = useMemo(
        () => [...new Set([...(writing !== null && !idle ? [writing] : []), ...Object.values(pending).flat()])],
        [writing, idle, pending],
    );
    const people = usePresence(target, editing);
    const value = useMemo(() => ({ target, people, fields, start, stop, setPending }), [target, people, fields, start, stop, setPending]);
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Los avatares para la barra de la ficha. */
export function RecordPresenceAvatars({ compact, className }: { compact?: boolean; className?: string }): JSX.Element | null {
    const ctx = useContext(Ctx);
    const fields = ctx?.fields;
    const labelOf = useCallback(
        (edit: PresenceEdit) => (typeof edit === 'number' ? (fields?.find((f) => f.id === edit)?.label ?? null) : null),
        [fields],
    );
    return ctx ? <PresenceAvatars people={ctx.people} labelOf={labelOf} compact={compact} className={className} /> : null;
}

/** El registro que se está mirando (`null` en el portal, el alta o la vista previa). */
export function useOpenRecord(): { listId: number; recordId: number } | null {
    const target = useContext(Ctx)?.target;
    return useMemo(() => (target?.type === 'record' ? { listId: target.list_id, recordId: target.record_id } : null), [target]);
}

const NOBODY: readonly PresencePerson[] = [];
const NOTHING: readonly PresenceEdit[] = [];

export interface EditPresence {
    /** Quién más lo está editando. */
    others: readonly PresencePerson[];
    /** Van en el contenedor del campo: el foco burbujea también desde un desplegable. */
    bind: { onFocus?: (e: FocusEvent) => void; onBlur?: () => void };
    /** Para lo que se edita en una ventanita: se está editando mientras esté abierta. */
    setEditing: (on: boolean) => void;
}

/** Un campo (o la descripción) de la ficha: dice cuándo se escribe en él y quién más lo edita. */
export function useEditPresence(edit: PresenceEdit | undefined): EditPresence {
    const ctx = useContext(Ctx);
    const people = ctx?.people;
    const start = ctx?.start;
    const stop = ctx?.stop;
    const others = useMemo(() => {
        if (!people || edit === undefined) return NOBODY;
        const hit = people.filter((p) => p.editing.includes(edit));
        return hit.length > 0 ? hit : NOBODY;
    }, [people, edit]);
    const bind = useMemo<EditPresence['bind']>(
        () =>
            start && stop && edit !== undefined
                ? // Volver al valor en reposo (Enter o Esc) también es terminar: el
                  // cuadro se quita con el foco adentro y no avisa que lo perdió.
                  { onFocus: (e) => (isWritingTarget(e.target) ? start(edit) : stop(edit)), onBlur: () => stop(edit) }
                : {},
        [start, stop, edit],
    );
    const setEditing = useCallback(
        (on: boolean) => {
            if (edit !== undefined) (on ? start : stop)?.(edit);
        },
        [start, stop, edit],
    );
    return { others, bind, setEditing };
}

/** Lo que quedó sin guardar en esta parte de la ficha también cuenta como «editando». */
export function usePendingPresence(edits: readonly PresenceEdit[]): void {
    const set = useContext(Ctx)?.setPending;
    const source = useId();
    const sign = JSON.stringify(edits);
    useEffect(() => {
        set?.(source, JSON.parse(sign) as PresenceEdit[]);
    }, [set, source, sign]);
    useEffect(() => () => set?.(source, NOTHING), [set, source]);
}

/** Lo mismo como componente: quien arma la ficha está por fuera del proveedor. */
export function PendingPresence({ edits }: { edits: readonly PresenceEdit[] }): null {
    usePendingPresence(edits);
    return null;
}

/** Los campos del borrador que cambiaron (y la descripción), por id. */
export function pendingEdits(fields: readonly FieldEntity[], patch: Readonly<Record<string, unknown>>, descriptionDirty: boolean): PresenceEdit[] {
    return [...(descriptionDirty ? [PRESENCE_DESCRIPTION as PresenceEdit] : []), ...fields.filter((f) => f.slug in patch).map((f) => f.id)];
}

const CONTROL = 'input:not([type="checkbox"], [type="radio"], [type="file"]), textarea, select, [contenteditable="true"]';

/**
 * ¿El foco cayó donde se cambia el valor? Un campo en reposo es un botón
 * («toca para editar»): pasar por él con Tab no es editarlo. En un
 * desplegable del campo (calendario, opciones) cualquier cosa cuenta.
 */
export function isWritingTarget(el: EventTarget | null): boolean {
    return el instanceof HTMLElement && (el.matches(CONTROL) || el.closest('[data-radix-popper-content-wrapper]') !== null);
}
