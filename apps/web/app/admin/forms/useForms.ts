import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CaptchaAvailability, CreateFormInput, DuplicateFormInput, FormDataConsentAvailability, FormDiscardedDto, FormDto, FormRescueResult, FormStatsDto, UpdateFormInput } from '@imagina-base/shared';

import { invalidateForList, recordsKeys } from '@/hooks/useRecords';
import { api } from '@/lib/api';

/**
 * v0.1.275 — Formularios públicos de una lista (ADR-S39). La clave usa el
 * ID numérico de la lista (regla de oro nº 7).
 */
export const formKeys = {
    all: ['forms'] as const,
    forList: (listId: number) => ['forms', listId] as const,
};

export function useForms(listId: number | undefined) {
    return useQuery({
        queryKey: formKeys.forList(listId ?? 0),
        queryFn: async () => (await api.get<FormDto[]>(`/lists/${listId}/forms`)).data,
        enabled: listId !== undefined && listId > 0,
        staleTime: 15_000,
    });
}

/**
 * v0.1.289 — ¿Se puede pedir captcha en los formularios de esta lista, y con
 * qué llaves (las de la empresa o las de la plataforma)?
 */
export function useCaptchaAvailability(listId: number | undefined) {
    return useQuery({
        queryKey: ['forms-captcha', listId ?? 0],
        queryFn: async () => (await api.get<CaptchaAvailability>(`/lists/${listId}/forms/captcha`)).data,
        enabled: listId !== undefined && listId > 0,
        staleTime: 60_000,
    });
}

/**
 * Ley 1581 — ¿La empresa tiene activa la autorización de tratamiento de datos
 * (y con qué texto)? Si la tiene, los formularios la piden por defecto.
 */
export function useDataConsentAvailability(listId: number | undefined) {
    return useQuery({
        queryKey: ['forms-data-consent', listId ?? 0],
        queryFn: async () => (await api.get<FormDataConsentAvailability>(`/lists/${listId}/forms/data-consent`)).data,
        enabled: listId !== undefined && listId > 0,
        staleTime: 60_000,
    });
}

export function useCreateForm(listId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: CreateFormInput) => (await api.post<FormDto>(`/lists/${listId}/forms`, input)).data,
        onSuccess: () => void qc.invalidateQueries({ queryKey: formKeys.forList(listId) }),
    });
}

/**
 * v0.1.388 — Duplicar un formulario: la copia nace sin publicar, con su
 * propia dirección y sin respuestas ni estadísticas.
 */
export function useDuplicateForm(listId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: { id: number; body?: DuplicateFormInput }) =>
            (await api.post<FormDto>(`/lists/${listId}/forms/${input.id}/duplicate`, input.body ?? {})).data,
        onSuccess: (doc) => {
            qc.setQueryData<FormDto[]>(formKeys.forList(listId), (prev) => (prev ? [...prev, doc] : prev));
            void qc.invalidateQueries({ queryKey: formKeys.forList(listId) });
        },
    });
}

export function useUpdateForm(listId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: { id: number; body: UpdateFormInput }) =>
            (await api.patch<FormDto>(`/lists/${listId}/forms/${input.id}`, input.body)).data,
        onSuccess: (doc) => {
            qc.setQueryData<FormDto[]>(formKeys.forList(listId), (prev) => prev?.map((f) => (f.id === doc.id ? doc : f)));
            void qc.invalidateQueries({ queryKey: formKeys.forList(listId) });
        },
    });
}

export function useDeleteForm(listId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (id: number) => {
            await api.delete(`/lists/${listId}/forms/${id}`);
        },
        onSuccess: () => void qc.invalidateQueries({ queryKey: formKeys.forList(listId) }),
    });
}

/**
 * Dirección absoluta del formulario (la que se comparte o se inserta). La
 * arma el servidor con el dominio propio de la empresa cuando lo tiene y
 * responde; si no, el origen desde donde se mira.
 */
export function formPublicUrl(form: Pick<FormDto, 'public_path' | 'public_url'>): string {
    return form.public_url ?? `${window.location.origin}${form.public_path}`;
}

/** El origen de esa dirección (de ahí se carga el script de inserción). */
export function formPublicOrigin(form: Pick<FormDto, 'public_path' | 'public_url' | 'public_origin'>): string {
    if (form.public_origin) return form.public_origin;
    try {
        return new URL(formPublicUrl(form)).origin;
    } catch {
        return window.location.origin;
    }
}


/**
 * v0.1.358 — Estadísticas de un formulario (visitas, empezados, enviados,
 * hasta dónde llegan, dónde lo dejan, de dónde vienen y el dispositivo).
 */
export function useFormStats(listId: number, formId: number | null, days: number) {
    return useQuery({
        queryKey: ['form-stats', listId, formId ?? 0, days],
        queryFn: async () => (await api.get<FormStatsDto>(`/lists/${listId}/forms/${formId}/stats?days=${days}`)).data,
        enabled: listId > 0 && formId !== null && formId > 0,
        staleTime: 20_000,
        refetchInterval: 60_000,
    });
}

/** v0.1.521 (ADR-S125) — Las respuestas que apartó el anti-robots. */
const discardedKey = (listId: number, formId: number) => ['form-discarded', listId, formId] as const;

export function useFormDiscarded(listId: number, formId: number | null) {
    return useQuery({
        queryKey: discardedKey(listId, formId ?? 0),
        queryFn: async () => (await api.get<FormDiscardedDto[]>(`/lists/${listId}/forms/${formId}/discarded`)).data,
        enabled: listId > 0 && formId !== null && formId > 0,
        staleTime: 10_000,
    });
}

export function useRescueDiscarded(listId: number, formId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (id: number) => (await api.post<FormRescueResult>(`/lists/${listId}/forms/${formId}/discarded/${id}/rescue`, {})).data,
        // También si falla: puede que otra persona ya la haya rescatado.
        onSettled: () => {
            void qc.invalidateQueries({ queryKey: discardedKey(listId, formId) });
            void qc.invalidateQueries({ queryKey: formKeys.forList(listId) });
            invalidateForList(qc, recordsKeys.all, listId);
        },
    });
}

/** Borra una (o todas, con `null`). */
export function useRemoveDiscarded(listId: number, formId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (id: number | null) => {
            await api.delete(`/lists/${listId}/forms/${formId}/discarded${id === null ? '' : `/${id}`}`);
        },
        onSettled: () => {
            void qc.invalidateQueries({ queryKey: discardedKey(listId, formId) });
            void qc.invalidateQueries({ queryKey: formKeys.forList(listId) });
        },
    });
}

/** v0.1.360 — Un formulario que acepta enlaces para actualizar un registro. */
export interface EditLinkForm {
    id: number;
    name: string;
    title: string;
    days: number;
}

/**
 * v0.1.360 — Los formularios publicados de la lista que aceptan enlaces para
 * actualizar un registro (la ficha ofrece «Enlace para actualizar»). Sin
 * permiso de editar registros, el servidor responde 403 y el botón no aparece.
 */
export function useEditLinkForms(listId: number | undefined) {
    return useQuery({
        queryKey: ['form-edit-links', listId ?? 0],
        queryFn: async () => (await api.get<EditLinkForm[]>(`/lists/${listId}/forms/edit-links`)).data,
        enabled: listId !== undefined && listId > 0,
        staleTime: 5 * 60_000,
        retry: false,
    });
}

/** v0.1.360 — Pide el enlace para actualizar un registro con un formulario. */
export async function createEditLink(listId: number, formId: number, recordId: number): Promise<{ url: string; expires_at: string }> {
    return (await api.post<{ url: string; expires_at: string }>(`/lists/${listId}/forms/${formId}/edit-link`, { record_id: recordId })).data;
}
