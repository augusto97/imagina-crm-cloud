import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { FILE_IMPORT_CONTENT_TYPE, backgroundJobActive, type BackgroundJobDto, type CreateBackgroundJobRequest } from '@imagina-base/shared';

import { api } from '@/lib/api';
import { getBootData } from '@/lib/boot';
import { useIsGuest } from '@/lib/guest';

import { bulkHistoryKeys } from './useBulkHistory';
import { fieldsKeys } from './useFields';
import { invalidateForList, recordsKeys } from './useRecords';

/**
 * v0.1.526 (ADR-S128) — Los trabajos en segundo plano de la persona: importar,
 * editar en bloque o exportar una lista grande lo hace el servidor, y la app
 * sólo mira cómo va. Un único origen: la lista de la bandeja (`jobsKeys.list`)
 * se actualiza por tiempo real; el diálogo que lanzó un trabajo pregunta por el
 * suyo (`watch=1`, así el servidor no avisa en la campana lo que ya se está viendo).
 */
export const jobsKeys = {
    all: ['jobs'] as const,
    list: ['jobs', 'list'] as const,
    one: (id: number) => ['jobs', id] as const,
};

const LIST_POLL_MS = 6_000;
const WATCH_POLL_MS = 1_500;

export function useBackgroundJobs() {
    const guest = useIsGuest();
    return useQuery({
        queryKey: jobsKeys.list,
        queryFn: async () => (await api.get<BackgroundJobDto[]>('/jobs')).data,
        enabled: !guest,
        staleTime: 60_000,
        // Con tiempo real basta; esto es la red por si la conexión en vivo se cortó.
        refetchInterval: (q) => (q.state.data?.some((j) => backgroundJobActive(j.status)) ? LIST_POLL_MS : false),
    });
}

/** El trabajo que un diálogo está mostrando. */
export function useWatchedJob(id: number | null) {
    return useQuery({
        queryKey: jobsKeys.one(id ?? 0),
        queryFn: async () => (await api.get<BackgroundJobDto>(`/jobs/${id}?watch=1`)).data,
        enabled: id !== null,
        staleTime: 0,
        refetchInterval: (q) => (q.state.data && !backgroundJobActive(q.state.data.status) ? false : WATCH_POLL_MS),
    });
}

export function useStartJob() {
    const qc = useQueryClient();
    return useMutation<BackgroundJobDto, Error, CreateBackgroundJobRequest>({
        // El archivo de una importación puede pesar más que el tope del resto del API.
        mutationFn: async (input) => (await api.post<BackgroundJobDto>('/jobs', input, { contentType: FILE_IMPORT_CONTENT_TYPE })).data,
        onSuccess: (job) => {
            qc.setQueryData(jobsKeys.one(job.id), job);
            qc.setQueryData<BackgroundJobDto[]>(jobsKeys.list, (prev) => (prev ? [job, ...prev.filter((j) => j.id !== job.id)] : prev));
            void qc.invalidateQueries({ queryKey: jobsKeys.list });
        },
    });
}

export function useCancelJob() {
    const qc = useQueryClient();
    return useMutation<BackgroundJobDto, Error, number>({
        mutationFn: async (id) => (await api.post<BackgroundJobDto>(`/jobs/${id}/cancel`, {})).data,
        onSuccess: (job) => {
            qc.setQueryData(jobsKeys.one(job.id), job);
            void qc.invalidateQueries({ queryKey: jobsKeys.list });
        },
    });
}

/** Quitar de la bandeja uno terminado, o todos los terminados. */
export function useDismissJob() {
    const qc = useQueryClient();
    return useMutation<void, Error, number | 'finished'>({
        mutationFn: async (id) => {
            await api.delete(`/jobs/${id}`);
        },
        onMutate: (id) => {
            qc.setQueryData<BackgroundJobDto[]>(jobsKeys.list, (prev) =>
                prev?.filter((j) => (id === 'finished' ? backgroundJobActive(j.status) : j.id !== id)),
            );
        },
        onSettled: () => void qc.invalidateQueries({ queryKey: jobsKeys.list }),
    });
}

/** El archivo que dejó un trabajo: un enlace del navegador lleva la empresa en `?t=`. */
export function jobFileUrl(job: Pick<BackgroundJobDto, 'id'>): string {
    const boot = getBootData();
    const base = boot.restRoot.replace(/\/$/, '');
    return `${base}/jobs/${job.id}/file${boot.tenantId !== null ? `?t=${boot.tenantId}` : ''}`;
}

/** Lo que cambió en la lista cuando un trabajo terminó (o se detuvo a mitad de camino). */
export function refreshAfterJob(qc: QueryClient, job: Pick<BackgroundJobDto, 'kind' | 'list'>): void {
    if (!job.list || job.kind === 'export') return;
    invalidateForList(qc, recordsKeys.all, job.list.id);
    void qc.invalidateQueries({ queryKey: bulkHistoryKeys.forList(job.list.id) });
    // Una importación puede haber creado campos u opciones.
    if (job.kind === 'import_create') invalidateForList(qc, fieldsKeys.all, job.list.id);
}

/** Los trabajos que un diálogo de esta pestaña está mostrando: la bandeja no los anuncia. */
const watched = new Set<number>();
export function isJobWatched(id: number): boolean {
    return watched.has(id);
}

export interface JobRun {
    job: BackgroundJobDto | null;
    /** Se está mandando al servidor (el archivo puede tardar en subir). */
    starting: boolean;
    active: boolean;
    start: (input: CreateBackgroundJobRequest) => Promise<void>;
    stop: () => void;
    stopping: boolean;
    reset: () => void;
}

/** Lanzar un trabajo desde un diálogo y seguirlo mientras esté abierto. */
export function useJobRun(onFinished?: (job: BackgroundJobDto) => void): JobRun {
    const qc = useQueryClient();
    const [id, setId] = useState<number | null>(null);
    const startM = useStartJob();
    const cancelM = useCancelJob();
    const { data } = useWatchedJob(id);
    const job = id !== null ? (data ?? null) : null;
    const active = job !== null && backgroundJobActive(job.status);

    useEffect(() => {
        if (id === null) return;
        watched.add(id);
        return () => {
            watched.delete(id);
        };
    }, [id]);

    const finishedRef = useRef<number | null>(null);
    const onFinishedRef = useRef(onFinished);
    onFinishedRef.current = onFinished;
    useEffect(() => {
        if (!job || active || finishedRef.current === job.id) return;
        finishedRef.current = job.id;
        refreshAfterJob(qc, job);
        void qc.invalidateQueries({ queryKey: jobsKeys.list });
        onFinishedRef.current?.(job);
    }, [job, active, qc]);

    const { mutateAsync: startAsync } = startM;
    const start = useCallback(
        async (input: CreateBackgroundJobRequest) => {
            const created = await startAsync(input);
            setId(created.id);
        },
        [startAsync],
    );
    const { mutate: cancel } = cancelM;
    const stop = useCallback(() => {
        if (id !== null) cancel(id);
    }, [id, cancel]);
    const reset = useCallback(() => setId(null), []);

    return { job, starting: startM.isPending, active, start, stop, stopping: cancelM.isPending || (job?.stopping ?? false), reset };
}
