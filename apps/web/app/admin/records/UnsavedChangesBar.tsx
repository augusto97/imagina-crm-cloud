import { Loader2, Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { __ } from '@/lib/i18n';

/**
 * v0.1.525 — Celular y tableta: «Guardar cambios» vive arriba de la ficha y,
 * al editar un campo de abajo, quedaba casi mil píxeles fuera de la pantalla.
 * Mientras haya algo sin guardar, esta barra acompaña pegada al fondo.
 *
 * Es `sticky` dentro del área de trabajo (no `fixed`): queda sola encima de la
 * barra de pestañas —que ya respeta el área segura del teléfono— y al final
 * de la ficha se apoya debajo del contenido sin tapar nada. Con el teclado
 * abierto sube lo que el teclado tapa.
 */
export function UnsavedChangesBar({
    dirty,
    saving,
    error,
    onSave,
    onDiscard,
}: {
    dirty: boolean;
    saving: boolean;
    error: string | null;
    onSave: () => void;
    onDiscard: () => void;
}): JSX.Element | null {
    const keyboard = useKeyboardHeight(dirty);
    if (!dirty) return null;
    return (
        <div
            role="region"
            aria-label={__('Cambios sin guardar')}
            data-testid="imcrm-record-unsaved-bar"
            className="imcrm-sticky imcrm--bottom-2 imcrm-z-20 imcrm--mx-3 imcrm--mb-2 imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-bg-card imcrm-px-3 imcrm-py-2 imcrm-shadow-[0_-4px_16px_-8px_hsl(var(--imcrm-foreground)/0.25)] sm:imcrm--mx-4 sm:imcrm-px-4 lg:imcrm-hidden"
            style={keyboard > 0 ? { transform: `translateY(calc(var(--imcrm-bottom-nav, 0px) - ${keyboard}px))` } : undefined}
        >
            {error !== null ? (
                // Sin `role="alert"`: la ficha ya lo anuncia con su propio aviso.
                <p className="imcrm-line-clamp-2 imcrm-min-w-0 imcrm-flex-1 imcrm-text-xs imcrm-leading-snug imcrm-text-destructive">
                    {error}
                </p>
            ) : (
                <p role="status" className="imcrm-min-w-0 imcrm-flex-1 imcrm-text-[13px] imcrm-leading-snug imcrm-text-foreground">
                    {__('Tienes cambios sin guardar')}
                </p>
            )}
            <Button variant="outline" className="imcrm-h-10 imcrm-shrink-0" onClick={onDiscard} disabled={saving} data-testid="imcrm-record-unsaved-discard">
                {__('Descartar')}
            </Button>
            <Button className="imcrm-h-10 imcrm-shrink-0 imcrm-gap-2" onClick={onSave} disabled={saving} data-testid="imcrm-record-unsaved-save">
                {saving ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden /> : <Save className="imcrm-h-4 imcrm-w-4" aria-hidden />}
                {saving ? __('Guardando…') : __('Guardar')}
            </Button>
        </div>
    );
}
