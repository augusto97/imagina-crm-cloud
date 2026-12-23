import { TriangleAlert } from 'lucide-react';

import { ApiError } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { saveErrorText } from './useSaveQueueLifecycle';

type FieldLike = Pick<FieldEntity, 'id' | 'slug' | 'label' | 'position'>;

/** Los campos con error, en el orden en que se ven (el título, primero). */
export function fieldsWithError<F extends FieldLike>(fields: readonly F[], errors: Record<string, string>, titleSlug?: string): F[] {
    return fields
        .filter((f) => errors[f.slug] !== undefined)
        .sort((a, b) => (a.slug === titleSlug ? -1 : b.slug === titleSlug ? 1 : a.position - b.position));
}

/** v0.1.525 — Qué decir junto al botón cuando no se guardó, y qué campos marcar. */
export function describeSaveError(
    err: unknown,
    fields: readonly FieldLike[],
    titleSlug?: string,
): { message: string; fieldErrors: Record<string, string> } {
    const fieldErrors = err instanceof ApiError ? err.errors : {};
    return {
        message: describeFieldErrors(fields, fieldErrors, titleSlug) ?? sprintf(/* translators: %s: motivo */ __('No se guardó: %s'), saveErrorText(err)),
        fieldErrors,
    };
}

/** Con nombre: «Revisa los campos marcados» no dice cuáles si están fuera de la pantalla. */
export function describeFieldErrors(fields: readonly FieldLike[], errors: Record<string, string>, titleSlug?: string): string | null {
    const what = fieldsToReview(fields, errors, titleSlug);
    return what === null ? null : sprintf(/* translators: %s: qué revisar */ __('No se guardó. %s'), what);
}

/** Lo mismo sin el «No se guardó.» (cuando el aviso ya lo dice en su título). */
export function fieldsToReview(fields: readonly FieldLike[], errors: Record<string, string>, titleSlug?: string): string | null {
    const bad = fieldsWithError(fields, errors, titleSlug);
    if (bad.length === 0) return null;
    if (bad.length === 1) {
        return sprintf(/* translators: 1: campo 2: motivo */ __('Revisa «%1$s»: %2$s'), bad[0]!.label, errors[bad[0]!.slug]!);
    }
    return sprintf(/* translators: %s: nombres de campos */ __('Revisa estos campos: %s.'), bad.map((f) => f.label).join(', '));
}

/**
 * Lleva la vista y el foco al primer campo con error. Las filas de campos no
 * exponen su control, pero sí su etiqueta (`for="field-<id>"`): el control es
 * lo primero enfocable que le sigue en la misma fila.
 */
export function focusFirstFieldError(root: ParentNode | null, fields: readonly FieldLike[], errors: Record<string, string>, titleSlug?: string): boolean {
    if (!root) return false;
    for (const field of fieldsWithError(fields, errors, titleSlug)) {
        const target = field.slug === titleSlug ? root.querySelector<HTMLElement>('[data-imcrm-title-input]') : fieldControl(root, field.id);
        if (!target) continue;
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
        return true;
    }
    return false;
}

const FOCUSABLE = 'input:not([type="hidden"]):not([hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex="0"]';

function fieldControl(root: ParentNode, fieldId: number): HTMLElement | null {
    const label = root.querySelector<HTMLElement>(`label[for="field-${fieldId}"], label[for="record-field-${fieldId}"]`);
    if (!label) return null;
    for (const el of label.parentElement?.parentElement?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []) {
        // Lo que va en la columna de la etiqueta (el historial) no es el control.
        if (!label.parentElement!.contains(el)) return el;
    }
    return label;
}

/** El error al lado del botón que se acaba de apretar (antes quedaba al final, fuera de la pantalla). */
export function SaveErrorNotice({ message, className }: { message: string | null; className?: string }): JSX.Element | null {
    if (message === null) return null;
    return (
        <div
            role="alert"
            data-testid="imcrm-save-error"
            className={cn('imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-bg-destructive/10 imcrm-px-5 imcrm-py-2.5 imcrm-text-sm imcrm-text-destructive', className)}
        >
            <TriangleAlert className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
            <span className="imcrm-min-w-0 imcrm-break-words">{message}</span>
        </div>
    );
}
