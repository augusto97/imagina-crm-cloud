import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

/**
 * v0.1.525 — Archivos que se están subiendo desde la ficha.
 *
 * El id del archivo recién llega al registro cuando la subida termina: si
 * mientras tanto se guardaba o se cerraba, el archivo se perdía sin avisar.
 * Quien tiene el botón «Guardar» (o la ficha que se guarda sola) cuenta las
 * subidas en marcha; los controles la avisan por contexto, así no hay que
 * pasarla por cada fila de campos.
 */
export interface UploadHandle {
    /** La subida terminó (bien o mal). Llamarla más de una vez no hace nada. */
    done: () => void;
    /** Se salió de la ficha: lo que se subió ya no es de este registro. */
    readonly cancelled: boolean;
}

export interface UploadTracker {
    begin: () => UploadHandle;
}

const NOOP: UploadTracker = { begin: () => ({ done: () => undefined, cancelled: false }) };

const UploadsContext = createContext<UploadTracker>(NOOP);

/** Para quien sube: `const upload = tracker.begin(); … upload.done()`. */
export function useUploadTracker(): UploadTracker {
    return useContext(UploadsContext);
}

export function PendingUploadsProvider({ tracker, children }: { tracker: UploadTracker; children: ReactNode }): JSX.Element {
    return <UploadsContext.Provider value={tracker}>{children}</UploadsContext.Provider>;
}

export interface PendingUploads {
    count: number;
    tracker: UploadTracker;
    /** Las que siguen en marcha dejan de contar y su resultado se ignora. */
    cancelAll: () => void;
}

export function usePendingUploads(): PendingUploads {
    const [count, setCount] = useState(0);
    const live = useRef(new Set<{ cancelled: boolean }>());
    const tracker = useMemo<UploadTracker>(
        () => ({
            begin: () => {
                const entry = { cancelled: false };
                live.current.add(entry);
                setCount(live.current.size);
                return {
                    done: () => {
                        if (live.current.delete(entry)) setCount(live.current.size);
                    },
                    get cancelled() {
                        return entry.cancelled;
                    },
                };
            },
        }),
        [],
    );
    const cancelAll = useCallback(() => {
        for (const entry of live.current) entry.cancelled = true;
        live.current.clear();
        setCount(0);
    }, []);
    return useMemo(() => ({ count, tracker, cancelAll }), [count, tracker, cancelAll]);
}
