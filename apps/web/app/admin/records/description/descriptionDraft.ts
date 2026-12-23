import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { JSONContent } from '@tiptap/react';
import { DESCRIPTION_CONFLICT_CODE, richDocToPlainText, richDocVersion, type RichDoc } from '@imagina-base/shared';

import { useToast } from '@/components/ui/toast';
import { fetchRecordDescription, useUpdateRecordDescription } from '@/hooks/useRecordDescription';
import { ApiError } from '@/lib/api';
import { copyText } from '@/lib/copyText';
import { __, sprintf } from '@/lib/i18n';

import { SaveQueue, isTransientError, type SaveState } from '../saveQueue';
import { browserOnline, saveErrorText, useSaveQueueLifecycle } from '../useSaveQueueLifecycle';

const AUTOSAVE_MS = 900;
/** Copiar el texto propio: entero (el tope sólo frena un documento absurdo). */
export const COPY_MAX = 200_000;

/**
 * Firma comparable de un documento. Ignora los párrafos vacíos del final (el
 * editor agrega uno para poder escribir debajo del último bloque; no es
 * contenido) — si no, cada apertura de la ficha "cambiaría" el documento.
 */
export function docKey(doc: JSONContent | null | undefined): string {
    if (doc === null || doc === undefined) return 'null';
    const content = [...(doc.content ?? [])];
    while (content.length > 0) {
        const last = content[content.length - 1];
        const empty =
            last !== undefined
            && last.type === 'paragraph'
            && (last.content === undefined || last.content.length === 0);
        if (!empty) break;
        content.pop();
    }
    if (content.length === 0) return 'null';
    return JSON.stringify({ ...doc, content });
}

export function isDescriptionConflict(err: unknown): boolean {
    return err instanceof ApiError && err.code === DESCRIPTION_CONFLICT_CODE;
}

/** Otra persona cambió la descripción mientras se editaba. */
export interface DescriptionConflict {
    /** Lo que hay guardado ahora (`undefined` = no se pudo leer). */
    theirs: RichDoc | null | undefined;
}

/**
 * v0.1.420 — El borrador de la descripción de un registro: lo crea quien
 * guarda (el botón «Guardar cambios», o la ficha diseñada que guarda sola) y
 * se lo pasa a `RecordDescription`. Vive más que el editor: cambiar de pestaña
 * en la ficha no pierde lo que no se alcanzó a guardar.
 */
export interface DescriptionDraft {
    /** Se guarda sola (ficha diseñada) o con «Guardar cambios». */
    readonly auto: boolean;
    /** Hay cambios que el servidor todavía no confirmó. */
    readonly dirty: boolean;
    readonly state: SaveState;
    readonly saving: boolean;
    /** Por qué no se pudo guardar (`null` = sin problemas). */
    readonly error: string | null;
    readonly conflict: DescriptionConflict | null;
    /** Sube al descartar: el editor vuelve a lo guardado. */
    readonly epoch: number;
    /** Guarda lo pendiente (si hay). Lanza si el servidor lo rechaza. */
    commit: () => Promise<void>;
    /** Manda ya lo pendiente. `true` = no queda nada sin guardar. */
    flush: () => Promise<boolean>;
    retry: () => Promise<boolean>;
    /** Vuelve a lo guardado. */
    discard: () => void;
    /** En un conflicto: vuelve a leer la otra versión. `false` = no se pudo. */
    loadTheirs: () => Promise<boolean>;
    /** En un conflicto: guardar la mía encima de la otra. */
    keepMine: () => Promise<void>;
    /** En un conflicto: quedarse con la otra (la mía se descarta). */
    takeTheirs: () => void;
    /** @internal lo usa `RecordDescription`. */
    mark: (doc: JSONContent | null) => void;
    /** @internal El editor acomodó el documento al cargar: es la nueva referencia. */
    adopt: (doc: JSONContent | null) => void;
    /** @internal Llegó lo del servidor. `true` = hay que volver a sembrar el editor. */
    sync: (doc: RichDoc | null) => boolean;
    /** @internal Lo escrito que no se guardó (`undefined` = nada pendiente). */
    unsavedDoc: () => JSONContent | null | undefined;
}

interface Work {
    doc: JSONContent | null;
}

/** Lo que se sabe de la versión guardada de UN registro. */
interface Tracking {
    recordId: number | null;
    /** Huella del documento del servidor del que parte lo que hay en pantalla. */
    base: string | null;
    /** `docKey` del editor cuando no hay nada que guardar. */
    savedKey: string | null;
    /** Versiones que ya reemplacé yo: si vuelven, es una lectura atrasada. */
    replaced: Set<string>;
    theirs: { version: string } | null;
}

const freshTracking = (recordId: number | null): Tracking => ({ recordId, base: null, savedKey: null, replaced: new Set(), theirs: null });

export function useDescriptionDraft(
    listKey: string | number,
    recordId: number | null,
    { auto = false, title = '' }: { auto?: boolean; title?: string } = {},
): DescriptionDraft {
    const qc = useQueryClient();
    const toast = useToast();
    const save = useUpdateRecordDescription(listKey, recordId ?? 0);
    const [state, setState] = useState<SaveState>('saved');
    const [error, setError] = useState<string | null>(null);
    const [conflict, setConflict] = useState<DescriptionConflict | null>(null);
    const [epoch, setEpoch] = useState(0);
    const told = useRef(false);
    const lastError = useRef<unknown>(null);

    const live = useRef({ save, qc, toast, listKey, recordId });
    live.current = { save, qc, toast, listKey, recordId };

    const track = useRef<Tracking>(freshTracking(recordId));

    const queueRef = useRef<SaveQueue<Work> | null>(null);
    queueRef.current ??= new SaveQueue<Work>({
        auto,
        delay: AUTOSAVE_MS,
        isOnline: browserOnline,
        onState: setState,
        merge: (_older, newer) => newer,
        send: async ({ doc }) => {
            const t = track.current;
            const l = live.current;
            const base = t.base;
            setError(null);
            const saved = await l.save.mutateAsync({ description: (doc as RichDoc | null) ?? null, ...(base !== null ? { baseVersion: base } : {}) });
            if (base !== null) t.replaced.add(base);
            t.base = richDocVersion(saved);
            t.replaced.delete(t.base);
            t.savedKey = docKey(doc);
            t.theirs = null;
            told.current = false;
            setConflict(null);
        },
        onFailure: (err, work) => {
            lastError.current = err;
            if (isDescriptionConflict(err)) {
                void openConflict.current();
                return { keep: work, block: true };
            }
            const text = saveErrorText(err);
            setError(text);
            // Con botón, el error va junto al botón; sola, se avisa una vez por racha.
            if (auto && !told.current) {
                told.current = true;
                live.current.toast.error(__('No se pudo guardar la descripción'), text);
            }
            return { keep: work, transient: isTransientError(err) };
        },
    });
    const queue = queueRef.current;

    // Otro registro en la misma ventana: nada pendiente. Durante el render (no
    // en un efecto) porque el editor, que es hijo, siembra ANTES que él.
    if (track.current.recordId !== recordId) track.current = freshTracking(recordId);
    const shownRecord = useRef(recordId);
    useEffect(() => {
        if (shownRecord.current === recordId) return;
        shownRecord.current = recordId;
        queue.discard();
        setError(null);
        setConflict(null);
    }, [recordId, queue]);

    /** Trae lo que quedó guardado, para poder verlo y para guardar encima a sabiendas. */
    const openConflict = useRef<() => Promise<boolean>>(async () => false);
    openConflict.current = async () => {
        const t = track.current;
        const l = live.current;
        let theirs: RichDoc | null | undefined;
        try {
            theirs = l.recordId === null ? null : await fetchRecordDescription(l.qc, l.listKey, l.recordId);
        } catch {
            theirs = undefined;
        }
        if (track.current !== t) return false;
        t.theirs = theirs === undefined ? null : { version: richDocVersion(theirs) };
        setConflict({ theirs });
        return theirs !== undefined;
    };
    // Leerla puede fallar (sin red, demasiadas peticiones): se dice, y los
    // botones siguen sirviendo para probar otra vez.
    const loadTheirs = useCallback(async (): Promise<boolean> => {
        const ok = await openConflict.current();
        if (!ok) live.current.toast.error(__('No se pudo leer la otra versión'), __('Lo tuyo sigue aquí. Prueba otra vez en un momento.'));
        return ok;
    }, []);

    useSaveQueueLifecycle(queue, auto, {
        title: () => sprintf(/* translators: %s: nombre del registro */ __('No se guardó tu descripción de «%s»'), title),
        reason: () => saveErrorText(lastError.current),
        // Reintentar volvería a chocar con la otra versión: que no pierda su texto.
        action: () => {
            const mine = queue.unsaved;
            if (!isDescriptionConflict(lastError.current) || mine === null) return null;
            return { label: __('Copiar mi texto'), onClick: () => void copyText(richDocToPlainText(mine.doc as RichDoc | null, COPY_MAX)) };
        },
    });

    const mark = useCallback(
        (doc: JSONContent | null) => {
            const key = docKey(doc);
            const waiting = queue.unsaved;
            // Mismo contenido (ruido de foco o selección): nada nuevo.
            if (waiting !== null ? docKey(waiting.doc) === key : key === track.current.savedKey) return;
            // Volvió a quedar como estaba guardado: no hay nada que guardar.
            if (key === track.current.savedKey && !queue.isSending) {
                queue.replacePending(null);
                setError(null);
                setConflict(null);
                return;
            }
            queue.push({ doc });
        },
        [queue],
    );

    const adopt = useCallback((doc: JSONContent | null) => {
        if (queue.unsaved === null) track.current.savedKey = docKey(doc);
    }, [queue]);

    const sync = useCallback(
        (doc: RichDoc | null): boolean => {
            const t = track.current;
            const version = richDocVersion(doc);
            if (t.base === null) {
                t.base = version;
                // El editor (hijo) pudo acomodar el documento antes que esto.
                t.savedKey ??= docKey(doc as JSONContent | null);
                return false;
            }
            // Con cambios propios no se toca la pantalla: si la otra versión es
            // distinta, el guardado lo va a decir (409).
            if (version === t.base || queue.unsaved !== null) return false;
            if (t.replaced.delete(version)) {
                const l = live.current;
                if (l.recordId !== null) void fetchRecordDescription(l.qc, l.listKey, l.recordId).catch(() => undefined);
                return false;
            }
            t.base = version;
            t.savedKey = docKey(doc as JSONContent | null);
            return true;
        },
        [queue],
    );

    const unsavedDoc = useCallback((): JSONContent | null | undefined => {
        const waiting = queue.unsaved;
        return waiting === null ? undefined : waiting.doc;
    }, [queue]);

    const flush = useCallback(() => queue.flush(), [queue]);
    const retry = useCallback(() => {
        told.current = false;
        return queue.retry();
    }, [queue]);
    const commit = useCallback(async () => {
        if (queue.unsaved === null) return;
        if (!(await queue.retry())) throw lastError.current instanceof Error ? lastError.current : new Error(__('No se pudo guardar la descripción'));
    }, [queue]);

    const discard = useCallback(() => {
        if (queue.unsaved === null) return;
        queue.discard();
        // El editor se vuelve a montar con lo guardado: `sync` toma esa versión.
        track.current = freshTracking(track.current.recordId);
        setError(null);
        setConflict(null);
        setEpoch((e) => e + 1);
    }, [queue]);

    const keepMine = useCallback(async () => {
        // Guardar encima de la versión que se acaba de mostrar; si cambió otra
        // vez en el medio, vuelve a preguntar.
        if (track.current.theirs === null && !(await loadTheirs())) return;
        const theirs = track.current.theirs;
        if (theirs === null) return;
        track.current.base = theirs.version;
        setConflict(null);
        await queue.retry();
    }, [queue, loadTheirs]);

    return useMemo(
        () => ({
            auto,
            dirty: state !== 'saved',
            state,
            saving: state === 'saving' && (auto || save.isPending),
            error,
            conflict,
            epoch,
            commit,
            flush,
            retry,
            discard,
            loadTheirs,
            keepMine,
            takeTheirs: discard,
            mark,
            adopt,
            sync,
            unsavedDoc,
        }),
        [auto, state, save.isPending, error, conflict, epoch, commit, flush, retry, discard, loadTheirs, keepMine, mark, adopt, sync, unsavedDoc],
    );
}
