import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FieldConvertPreview } from '@imagina-base/shared';

import { formulaConfigFromComputed } from './formula/formulaConvert';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { ApiError, api } from '@/lib/api';
import { conversionSummary, type ConversionSummary } from '@/lib/fieldConversionText';
import { cleanFieldConfig, readOptionRows, writeOptionRows } from '@/lib/fieldOptions';
import { fieldTypeLabel } from '@/lib/fieldTypeCatalog';
import { __, sprintf } from '@/lib/i18n';
import { newFieldConfig } from '@/lib/newFieldConfig';
import type { FieldEntity, FieldTypeSlug } from '@/types/field';

/**
 * v0.1.525 — Con qué configuración queda el editor al elegir otro tipo.
 *
 * Volver al tipo original recupera su config: antes quedaba vacía y guardar
 * borraba las opciones del campo.
 */
export function configForType(
    field: FieldEntity | null | undefined,
    next: FieldTypeSlug | '',
    listFields: FieldEntity[],
): Record<string, unknown> {
    if (!field) return newFieldConfig(next);
    if (next === field.type) return field.config ?? {};
    // Fórmulas (A1): «Convertir en fórmula» arranca con la fórmula equivalente
    // al calculado, para revisarla.
    if (next === 'formula' && field.type === 'computed') return formulaConfigFromComputed(field.config ?? {}, listFields);
    // Entre selecciones las opciones son las mismas (el grupo de estado sólo vale en la simple).
    if (isOptionsType(next) && isOptionsType(field.type)) {
        const rows = readOptionRows(field.config ?? {});
        return { options: writeOptionRows(next === 'select' ? rows : rows.map((o) => ({ ...o, group: null }))) };
    }
    return newFieldConfig(next);
}

function isOptionsType(type: string): boolean {
    return type === 'select' || type === 'multi_select';
}

export type ConversionState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; summary: ConversionSummary }
    /** No se pudo contar. */
    | { status: 'error' };

/**
 * Qué pasaría con lo guardado si el campo pasa a `type`: se le pregunta al
 * servidor (que cuenta con el mismo convertidor que después escribe) y, al
 * guardar, se confirma sólo si algo se pierde.
 */
export function useFieldConversion(
    listId: number,
    field: FieldEntity | null | undefined,
    type: FieldTypeSlug | '',
    config: Record<string, unknown>,
): { state: ConversionState; confirmConversion: () => Promise<boolean> } {
    const qc = useQueryClient();
    const confirm = useConfirm();
    // De calculado a fórmula no se guarda nada: no hay qué contar.
    const converting = field !== null && field !== undefined && type !== '' && type !== field.type && type !== 'formula';

    const cleaned = cleanFieldConfig(type, config);
    const body = JSON.stringify({ type, config: cleaned.ok ? cleaned.config : config });
    const settled = useDebouncedValue(body, 400);

    const options = (payload: string) => ({
        // El id de la lista en el índice 1, como en todas las keys.
        queryKey: ['field-convert-preview', String(listId), field?.id ?? 0, field?.type ?? '', payload] as const,
        queryFn: async (): Promise<FieldConvertPreview> =>
            (await api.post<FieldConvertPreview>(`/lists/${listId}/fields/${field?.id}/convert-preview`, JSON.parse(payload))).data,
        retry: false,
    });
    const query = useQuery({ ...options(settled), enabled: converting && settled === body, staleTime: 10_000 });

    let state: ConversionState = { status: 'idle' };
    if (converting) {
        if (settled !== body || query.isPending) state = { status: 'loading' };
        else if (query.isError) state = { status: 'error' };
        else state = { status: 'ready', summary: conversionSummary(query.data, field.type, type) };
    }

    const confirmConversion = async (): Promise<boolean> => {
        if (!converting) return true;
        const title = sprintf(__('¿Cambiar «%1$s» a %2$s?'), field.label, fieldTypeLabel(type));
        let preview: FieldConvertPreview;
        try {
            // Siempre fresca: entre el aviso y el Guardar pudieron cargar más registros.
            preview = await qc.fetchQuery({ ...options(body), staleTime: 0 });
        } catch (err) {
            // Un rechazo (configuración inválida) lo explica el propio guardado.
            if (err instanceof ApiError && err.status === 400) return true;
            return confirm({
                title,
                description: __('No se pudo revisar qué pasa con los valores guardados. Los que no encajen en el tipo nuevo quedarán vacíos, y eso no se puede deshacer.'),
                confirmLabel: __('Cambiar de todas formas'),
                destructive: true,
            });
        }
        const summary = conversionSummary(preview, field.type, type);
        if (!summary.loses) return true;
        return confirm({
            title,
            description: `${summary.lines.join(' ')} ${__('Esto no se puede deshacer.')}`,
            confirmLabel: __('Cambiar el tipo'),
            destructive: true,
        });
    };

    return { state, confirmConversion };
}
