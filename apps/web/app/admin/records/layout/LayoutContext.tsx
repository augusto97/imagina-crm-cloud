import { createContext, useContext, useMemo } from 'react';
import { DERIVED_FIELD_TYPES } from '@/lib/fieldTypeCatalog';
import { conditionHiddenFields } from '@/lib/fieldVisibility';
import { readListFeatures, type ListFeatures, type PortalPaymentsBlockData } from '@imagina-base/shared';

import type { PortalBootData } from '@/portal/types';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';
import type { RecordEntity } from '@/types/record';

import type { DescriptionDraft } from '../description/descriptionDraft';
import type { ResolvedTheme } from './layoutTheme';

/**
 * v0.1.230 — Lo que comparten todos los bloques de la ficha: el registro,
 * sus campos, los valores vivos (autoguardado), el tema y los datos
 * calculados por el servidor. Evita pasar diez props a cada bloque.
 */
export interface LayoutCtx {
    list: ListSummary;
    record: RecordEntity;
    fields: FieldEntity[];
    fieldsById: Map<number, FieldEntity>;
    values: Record<string, unknown>;
    setValue: (slug: string, value: unknown) => void;
    errors: Record<string, string>;
    lockedReasons: Record<string, string | null>;
    canEdit: boolean;
    theme: ResolvedTheme;
    currentUserId: number;
    isAdmin: boolean;
    data: Record<string, unknown> | undefined;
    dataLoading: boolean;
    /** Modo vista previa del editor: sin guardar ni navegar. */
    preview?: boolean;
    /**
     * v0.1.233 — dónde se dibuja: la ficha del equipo (default) o el portal
     * del cliente (sin enlaces al admin; edita sólo lo marcado editable).
     */
    mode?: 'record' | 'portal';
    /** Reemplaza la regla de edición por campo (el portal usa sus editables). */
    canEditField?: (field: FieldEntity) => boolean;
    /** Portal: lo que necesitan comentarios y actividad para hablar con /portal/*. */
    portalBoot?: PortalBootData;
    /** Portal: de qué lista lee cada bloque de datos (lo dice el servidor). */
    blockLists?: Record<string, number>;
    /** v0.1.289 — portal: los datos de cada bloque «Pagos» (por id de bloque). */
    portalPayments?: Record<string, PortalPaymentsBlockData>;
    /** v0.1.525 — lo escrito en la descripción (vive en la ficha: cambiar de pestaña no lo pierde). */
    description?: DescriptionDraft;
}

export const LayoutContext = createContext<LayoutCtx | null>(null);

export function useLayoutCtx(): LayoutCtx {
    const ctx = useContext(LayoutContext);
    if (!ctx) throw new Error('useLayoutCtx fuera de la ficha');
    return ctx;
}

// v0.1.300 — también el ID automático y las columnas de sistema.
const DERIVED: ReadonlySet<string> = DERIVED_FIELD_TYPES;

/** ¿Este campo se puede editar aquí? Una sola regla para todos los bloques. */
export function fieldEditable(ctx: LayoutCtx, field: FieldEntity): boolean {
    if (ctx.preview) return false;
    if (ctx.canEditField) return ctx.canEditField(field);
    return ctx.canEdit && (ctx.lockedReasons[field.slug] ?? null) === null && !DERIVED.has(field.type);
}

/**
 * v0.1.457 (A7) — Los campos que su condición «Mostrar sólo si…» oculta con
 * los valores VIVOS de la ficha (aparecen al cumplirse). En el editor de la
 * ficha (vista previa) se ven todos: quien diseña tiene que poder elegirlos.
 */
export function useConditionHiddenIds(): ReadonlySet<number> {
    const ctx = useLayoutCtx();
    return useMemo(
        () => (ctx.preview ? new Set<number>() : new Set(conditionHiddenFields(ctx.fields, ctx.values).keys())),
        [ctx.preview, ctx.fields, ctx.values],
    );
}

/**
 * v0.1.475 (ADR-S115) — Las funciones que la lista tiene encendidas. En el
 * portal la lista no trae sus ajustes: se leen como siempre (todo encendido),
 * y ahí esos bloques igual no se dibujan.
 */
export function useLayoutFeatures(): ListFeatures {
    const settings = useLayoutCtx().list.settings as Record<string, unknown> | undefined;
    return useMemo(() => readListFeatures(settings), [settings]);
}
