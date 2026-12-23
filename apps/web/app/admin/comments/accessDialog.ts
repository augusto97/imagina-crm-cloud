import { create } from 'zustand';

/** ADR-S128 — «Dar acceso» desde un aviso: la lista (alguien del equipo) o sólo el registro (alguien de afuera). */
export type AccessRequest = { kind: 'list'; listId: number | string } | { kind: 'record'; listId: number; recordId: number };

/**
 * Vive fuera de la ficha: el aviso dura más que ella y su botón tiene que
 * seguir sirviendo aunque ya se haya cerrado.
 */
export const useAccessDialog = create<{ request: AccessRequest | null }>(() => ({ request: null }));

export const openAccessDialog = (request: AccessRequest): void => useAccessDialog.setState({ request });
export const closeAccessDialog = (): void => useAccessDialog.setState({ request: null });
