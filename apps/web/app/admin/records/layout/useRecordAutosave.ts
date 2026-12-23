import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useToast } from '@/components/ui/toast';
import { useUpdateRecord } from '@/hooks/useRecords';
import { ApiError } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

import { isCloseCancelled, type CloseCancelledError } from '../dependencies/closeGuard';
import { fieldsToReview } from '../saveErrors';
import { SaveQueue, isTransientError, type SaveState } from '../saveQueue';
import { browserOnline, saveErrorText, useSaveQueueLifecycle } from '../useSaveQueueLifecycle';
import { layoutDataKeys } from './useLayoutData';

const DELAY_MS = 700;

type Values = Record<string, unknown>;

const isEmpty = (o: Values): boolean => Object.keys(o).length === 0;

/** Los campos de `patch` que el servidor rechazó, y los que no tuvieron nada que ver. */
export function splitRejected(patch: Values, errors: Record<string, string>): { bad: Values; rest: Values } {
    const bad: Values = {};
    const rest: Values = {};
    for (const [slug, v] of Object.entries(patch)) (slug in errors ? bad : rest)[slug] = v;
    return { bad, rest };
}

/**
 * v0.1.230 — La ficha nueva guarda SOLA, campo por campo (como ClickUp o
 * Notion): no hay botón "Guardar" que olvidarse de apretar. Los cambios se
 * juntan unos instantes (escribir no manda una petición por tecla) y se
 * mandan sólo los campos que cambiaron.
 *
 * Mientras un campo tiene un cambio sin confirmar, la versión del servidor no
 * lo pisa (si no, lo que llega de la respuesta anterior borraría lo que la
 * persona sigue escribiendo).
 *
 * v0.1.525 — Si el guardado falla, lo escrito se queda en pantalla y pendiente
 * (`SaveQueue`): un reintento solo y, si no, «Sin guardar · Reintentar». Un
 * valor que el servidor rechaza no se reintenta: su error va en el campo y los
 * demás se guardan sin él.
 */
export function useRecordAutosave(listId: number, record: RecordEntity, title: string, fields: readonly FieldEntity[] = []) {
    const update = useUpdateRecord(listId);
    const toast = useToast();
    const qc = useQueryClient();
    const server = useMemo<Values>(() => ({ ...record.fields, ...record.relations }), [record]);
    const [values, setValues] = useState<Values>(server);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [queueState, setQueueState] = useState<SaveState>('saved');
    const [hasRejected, setHasRejected] = useState(false);
    const serverRef = useRef(server);
    serverRef.current = server;
    /** Lo que el servidor no aceptó: no se vuelve a mandar hasta que cambie o se pida. */
    const rejected = useRef<Values>({});
    const reason = useRef('');
    /** Un aviso por racha de fallos, no uno por intento. */
    const told = useRef(false);

    const setRejected = useCallback((next: Values): void => {
        rejected.current = next;
        setHasRejected(!isEmpty(next));
    }, []);

    // Lo último de cada render, para la cola (que vive lo que la ficha).
    const live = useRef({ update, toast, qc, fields, recordId: record.id });
    live.current = { update, toast, qc, fields, recordId: record.id };

    const queueRef = useRef<SaveQueue<Values> | null>(null);
    queueRef.current ??= new SaveQueue<Values>({
        delay: DELAY_MS,
        isOnline: browserOnline,
        onState: setQueueState,
        merge: (older, newer) => ({ ...older, ...newer }),
        send: async (patch) => {
            const l = live.current;
            await l.update.mutateAsync({ id: l.recordId, values: patch });
            told.current = false;
            setErrors((e) => {
                const next = { ...e };
                for (const k of Object.keys(patch)) delete next[k];
                return next;
            });
            // Los gráficos de la ficha pueden depender de lo que cambió.
            void l.qc.invalidateQueries({ queryKey: layoutDataKeys.all });
        },
        onFailure: (err, patch) => {
            // A8 — canceló el cierre de algo bloqueado: lo local vuelve a lo
            // guardado (si no, la ficha mostraría «Completado» sin estarlo) y
            // lo demás que se había escrito junto al estado se guarda igual.
            if (isCloseCancelled(err)) {
                const slug = (err as CloseCancelledError).statusSlug;
                if (!(slug in (queueRef.current?.queued ?? {}))) setValues((v) => ({ ...v, [slug]: serverRef.current[slug] }));
                const { [slug]: _skip, ...rest } = patch;
                void _skip;
                return { keep: isEmpty(rest) ? null : rest, again: true };
            }
            reason.current = saveErrorText(err);
            const fieldErrors = err instanceof ApiError ? err.errors : {};
            if (!isEmpty(fieldErrors)) setErrors((e) => ({ ...e, ...fieldErrors }));
            const { bad, rest } = splitRejected(patch, fieldErrors);
            if (!isEmpty(bad)) {
                setRejected({ ...rejected.current, ...bad });
                live.current.toast.error(__('No se pudo guardar'), fieldsToReview(live.current.fields, fieldErrors) ?? Object.values(fieldErrors)[0] ?? reason.current);
                return { keep: isEmpty(rest) ? null : rest, again: true };
            }
            if (!told.current) {
                told.current = true;
                live.current.toast.error(__('No se pudo guardar'), reason.current);
            }
            return { keep: patch, transient: isTransientError(err) };
        },
    });
    const queue = queueRef.current;

    useSaveQueueLifecycle(queue, true, {
        title: () => sprintf(/* translators: %s: nombre del registro */ __('No se guardaron tus cambios en «%s»'), title),
        reason: () => reason.current,
    });

    // Lo que llega del servidor reemplaza lo local, salvo lo que no se guardó.
    useEffect(() => {
        setValues((local) => {
            const next = { ...server };
            for (const k of Object.keys({ ...rejected.current, ...queue.unsaved })) next[k] = local[k];
            return next;
        });
    }, [server, queue]);

    const setValue = useCallback(
        (slug: string, value: unknown): void => {
            setValues((v) => ({ ...v, [slug]: value }));
            if (slug in rejected.current) {
                const { [slug]: _old, ...rest } = rejected.current;
                void _old;
                setRejected(rest);
            }
            queue.push({ [slug]: value });
        },
        [queue, setRejected],
    );

    /** Manda ya lo pendiente. `true` = no queda nada sin guardar. */
    const flush = useCallback(async (): Promise<boolean> => (await queue.flush()) && isEmpty(rejected.current), [queue]);

    /** «Reintentar»: también lo que el servidor había rechazado. */
    const retry = useCallback(async (): Promise<boolean> => {
        told.current = false;
        if (!isEmpty(rejected.current)) {
            const again = rejected.current;
            setRejected({});
            queue.push({ ...again, ...queue.unsaved });
        }
        return (await queue.retry()) && isEmpty(rejected.current);
    }, [queue, setRejected]);

    /** La persona decidió salir sin guardarlo. */
    const discard = useCallback((): void => {
        queue.discard();
        setRejected({});
        setErrors({});
        setValues(serverRef.current);
    }, [queue, setRejected]);

    const state: SaveState = queueState === 'saved' && hasRejected ? 'unsaved' : queueState;
    return { values, setValue, errors, state, saving: state === 'saving', flush, retry, discard };
}
