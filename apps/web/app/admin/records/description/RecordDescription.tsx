import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import type { RichDoc } from '@imagina-base/shared';
import { AlignLeft, Check, Dot, Loader2 } from 'lucide-react';

import { useListFeatures } from '@/hooks/useListFeatures';
import { useRecordDescription, useUpdateRecordDescription } from '@/hooks/useRecordDescription';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// El motor del editor pesa (~100 KB gz): sólo se descarga al abrir una ficha,
// nunca al cargar la tabla.
const DescriptionEditor = lazy(() =>
    import('./DescriptionEditor').then((m) => ({ default: m.DescriptionEditor })),
);

interface RecordDescriptionProps {
    listKey: string | number;
    /** Slug de la lista (para el selector de registro a mencionar). */
    listSlug?: string;
    recordId: number;
    /** Sin permiso de edición el documento se ve, pero no se toca. */
    editable: boolean;
    className?: string;
    /**
     * v0.1.234 — `block`: el título con el mismo estilo que el resto de los
     * bloques de la ficha diseñada (en vez de la etiqueta en mayúsculas).
     */
    heading?: 'label' | 'block';
    /**
     * v0.1.420 — Con borrador, la descripción NO se guarda sola: cuenta como
     * un cambio más del registro (activa «Guardar cambios», se guarda con él
     * y «Cancelar» la descarta). Lo usan el modal y la página del registro,
     * donde los campos también se guardan con el botón. Sin borrador (la ficha
     * diseñada, donde todo se guarda solo) sigue el guardado automático.
     */
    draft?: DescriptionDraft;
}

const AUTOSAVE_MS = 900;

/**
 * v0.1.420 — El borrador de la descripción de un registro: lo crea quien
 * tiene el botón «Guardar cambios» y se lo pasa a `RecordDescription`.
 */
export interface DescriptionDraft {
    /** Hay cambios sin guardar en la descripción. */
    readonly dirty: boolean;
    readonly saving: boolean;
    readonly error: boolean;
    /** Sube al descartar: el editor vuelve a lo guardado. */
    readonly epoch: number;
    /** Guarda lo pendiente (si hay). Lanza si el servidor lo rechaza. */
    commit: () => Promise<void>;
    /** Vuelve a lo guardado. */
    discard: () => void;
    /** @internal lo usa `RecordDescription`. */
    mark: (doc: JSONContent | null) => void;
    /** @internal lo usa `RecordDescription`. */
    clear: () => void;
}

export function useDescriptionDraft(listKey: string | number, recordId: number | null): DescriptionDraft {
    const save = useUpdateRecordDescription(listKey, recordId ?? 0);
    const { mutateAsync } = save;
    const [dirty, setDirty] = useState(false);
    const [epoch, setEpoch] = useState(0);
    const dirtyRef = useRef(false);
    const pending = useRef<JSONContent | null>(null);

    // Otro registro: nada pendiente.
    useEffect(() => {
        dirtyRef.current = false;
        pending.current = null;
        setDirty(false);
    }, [recordId]);

    const mark = useCallback((doc: JSONContent | null) => {
        pending.current = doc;
        dirtyRef.current = true;
        setDirty(true);
    }, []);
    const clear = useCallback(() => {
        dirtyRef.current = false;
        setDirty(false);
    }, []);
    const commit = useCallback(async () => {
        if (!dirtyRef.current || recordId === null) return;
        const doc = pending.current;
        await mutateAsync((doc as RichDoc | null) ?? null);
        // Si se siguió escribiendo mientras se guardaba, queda pendiente.
        if (pending.current === doc) {
            dirtyRef.current = false;
            setDirty(false);
        }
    }, [mutateAsync, recordId]);
    const discard = useCallback(() => {
        if (!dirtyRef.current) return;
        dirtyRef.current = false;
        pending.current = null;
        setDirty(false);
        setEpoch((e) => e + 1);
    }, []);

    return useMemo(
        () => ({ dirty, saving: save.isPending, error: save.isError, epoch, commit, discard, mark, clear }),
        [dirty, save.isPending, save.isError, epoch, commit, discard, mark, clear],
    );
}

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

/**
 * Descripción del registro (v0.1.133) — el cuerpo tipo documento de la ficha,
 * como el de una tarea de ClickUp.
 *
 * Guarda SOLO (autosave con debounce) y avisa el estado en una línea discreta:
 * nadie tiene que acordarse de apretar un botón para no perder lo escrito.
 */
export function RecordDescription({
    listKey,
    listSlug,
    recordId,
    editable,
    className,
    heading = 'label',
    draft,
}: RecordDescriptionProps): JSX.Element {
    const { data, isLoading } = useRecordDescription(listKey, recordId);
    // v0.1.475 — sin subtareas en la lista, el menú «/» no ofrece crearlas.
    const features = useListFeatures(listKey);
    const save = useUpdateRecordDescription(listKey, recordId);
    const { mutate } = save;

    const [dirty, setDirty] = useState(false);
    /**
     * La verdad de "hay algo sin guardar" vive en un ref: al cerrar con Esc el
     * blur del editor y el desmontaje llaman a `flush` en el MISMO tick, y con
     * el estado de React los dos veían `dirty=true` → la descripción se
     * guardaba dos veces.
     */
    const dirtyRef = useRef(false);
    const pending = useRef<JSONContent | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    /**
     * Última versión que el servidor tiene (o que ya le mandamos).
     *
     * Es el guard contra un borrado accidental: al montar, el editor emite un
     * cambio propio (agrega el párrafo final, normaliza el documento) que NO
     * es una edición del usuario. Sin esta comparación, abrir una ficha
     * mandaba `null` y BORRABA la descripción que había.
     */
    const serverKey = docKey((data ?? null) as JSONContent | null);
    const lastSent = useRef(serverKey);
    useEffect(() => {
        lastSent.current = serverKey;
    }, [serverKey, recordId]);

    const send = useCallback(
        (doc: JSONContent | null) => {
            lastSent.current = docKey(doc);
            mutate((doc as RichDoc | null) ?? null);
        },
        [mutate],
    );

    const flush = useCallback(() => {
        // Con borrador lo guarda el botón «Guardar cambios», no el blur.
        if (draft) return;
        if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
        }
        if (!dirtyRef.current) return;
        dirtyRef.current = false;
        setDirty(false);
        send(pending.current);
    }, [send, draft]);

    const handleChange = useCallback(
        (doc: JSONContent | null, fromUser: boolean) => {
            if (!fromUser) {
                // Normalización del editor al cargar (no la escribió nadie):
                // se adopta como nueva referencia y NO se guarda.
                lastSent.current = docKey(doc);
                return;
            }
            // Mismo contenido (ruido de foco/selección) → tampoco se guarda.
            if (docKey(doc) === lastSent.current) {
                // Con borrador: volvió a quedar como estaba → nada pendiente.
                draft?.clear();
                return;
            }
            if (draft) {
                draft.mark(doc);
                return;
            }
            pending.current = doc;
            dirtyRef.current = true;
            setDirty(true);
            if (timer.current !== null) clearTimeout(timer.current);
            timer.current = setTimeout(() => {
                timer.current = null;
                if (!dirtyRef.current) return;
                dirtyRef.current = false;
                setDirty(false);
                send(pending.current);
            }, AUTOSAVE_MS);
        },
        [send, draft],
    );

    // Al desmontar (cerrar el modal, navegar) se guarda lo que quedó pendiente:
    // el debounce no puede costarle al usuario los últimos segundos de escritura.
    const flushRef = useRef(flush);
    flushRef.current = flush;
    useEffect(
        () => () => {
            flushRef.current();
        },
        [recordId],
    );

    const status = draft
        ? draft.saving
            ? { icon: Loader2, text: __('Guardando…'), spin: true }
            : draft.dirty
                ? { icon: Dot, text: __('Sin guardar'), spin: false }
                : null
        : dirty || save.isPending
            ? { icon: Loader2, text: __('Guardando…'), spin: true }
            : save.isSuccess
                ? { icon: Check, text: __('Guardado'), spin: false }
                : null;
    const failed = draft ? draft.error : save.isError;

    // Quien sólo puede mirar no necesita un «Descripción» con nada debajo (el
    // bloque de la ficha diseñada sí se queda: el editor lo muestra para ubicarlo).
    if (!editable && heading !== 'block' && !isLoading && (data ?? null) === null) return <></>;

    return (
        <section className={cn('imcrm-relative', className)} data-imcrm-description>
            <div className="imcrm-mb-1 imcrm-flex imcrm-items-center imcrm-gap-2">
                {heading === 'block' ? (
                    <h3 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-[13px] imcrm-font-semibold imcrm-tracking-tight imcrm-text-foreground">
                        <AlignLeft className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground" aria-hidden />
                        {__('Descripción')}
                    </h3>
                ) : (
                    <h3 className="imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                        {__('Descripción')}
                    </h3>
                )}
                {status !== null && (
                    <span className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-text-muted-foreground">
                        <status.icon
                            className={cn('imcrm-h-3 imcrm-w-3', status.spin && 'imcrm-animate-spin')}
                            aria-hidden
                        />
                        {status.text}
                    </span>
                )}
                {failed && (
                    <span className="imcrm-text-[11px] imcrm-text-destructive">
                        {__('No se pudo guardar')}
                    </span>
                )}
            </div>

            {isLoading ? (
                <div className="imcrm-h-16 imcrm-animate-pulse imcrm-rounded-md imcrm-bg-muted/60" />
            ) : (
                <Suspense fallback={<div className="imcrm-h-16" />}>
                    <DescriptionEditor
                        key={draft ? `${recordId}:${draft.epoch}` : recordId}
                        value={(data ?? null) as JSONContent | null}
                        editable={editable}
                        listSlug={listSlug ?? (typeof listKey === 'string' ? listKey : undefined)}
                        recordId={recordId}
                        aiListKey={listKey}
                        allowSubtasks={features?.subtasks ?? true}
                        onChange={handleChange}
                        onBlurFlush={draft ? undefined : flush}
                    />
                </Suspense>
            )}
        </section>
    );
}
