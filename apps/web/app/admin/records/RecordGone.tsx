import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowLeft, CloudOff, FileQuestion, Loader2 } from 'lucide-react';

import { isGoneError } from '@/lib/queryState';
import { Button } from '@/components/ui/button';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const goneText = (): string => __('Este registro ya no existe o no tienes acceso.');

/**
 * v0.1.525 — El registro que se está mirando se borró (o se perdió el acceso).
 * Antes la ficha seguía como si nada y el único rastro era un error suelto en
 * «Comentarios». Lo escrito se deja a la vista: se puede copiar.
 */
export function RecordGoneNotice({ unsaved, onBack, className }: { unsaved: boolean; onBack: () => void; className?: string }): JSX.Element {
    return (
        <div
            role="alert"
            data-testid="imcrm-record-gone"
            className={cn('imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-3 imcrm-gap-y-2 imcrm-bg-destructive/10 imcrm-px-4 imcrm-py-2.5 imcrm-text-sm imcrm-text-destructive', className)}
        >
            <FileQuestion className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
            <p className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-56">
                <span className="imcrm-font-medium">{goneText()}</span>
                {unsaved && <> {__('Lo que escribiste no se puede guardar: cópialo antes de salir.')}</>}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={onBack} className="imcrm-h-10 imcrm-gap-1.5 imcrm-text-foreground sm:imcrm-h-8">
                <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                {__('Volver a la lista')}
            </Button>
        </div>
    );
}

/** Un enlace (`?record=`) a un registro que no se puede abrir: antes no pasaba nada. */
export function RecordUnavailableDialog({
    query,
    onClose,
}: {
    query: { error: unknown; isFetching: boolean; refetch: () => unknown };
    onClose: () => void;
}): JSX.Element {
    const gone = isGoneError(query.error);
    const Icon = gone ? FileQuestion : CloudOff;
    return (
        <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-40 imcrm-bg-black/40 imcrm-backdrop-blur-sm imcrm-animate-imcrm-fade-in" />
                <div className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-flex imcrm-items-center imcrm-justify-center imcrm-p-4">
                    <DialogPrimitive.Content
                        data-testid="imcrm-record-unavailable"
                        className="imcrm-flex imcrm-w-full imcrm-max-w-sm imcrm-flex-col imcrm-items-center imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-6 imcrm-text-center imcrm-text-card-foreground imcrm-shadow-imcrm-xl"
                    >
                        <Icon className="imcrm-h-8 imcrm-w-8 imcrm-text-muted-foreground" aria-hidden />
                        <DialogPrimitive.Title className="imcrm-text-base imcrm-font-semibold">
                            {gone ? goneText() : __('No se pudo abrir el registro')}
                        </DialogPrimitive.Title>
                        <DialogPrimitive.Description className="imcrm-text-sm imcrm-text-muted-foreground">
                            {gone
                                ? __('Puede que alguien lo haya borrado. Si lo necesitas, pídele a quien administra la lista que lo busque en la papelera.')
                                : query.error instanceof Error
                                  ? query.error.message
                                  : __('Vuelve a intentarlo en un momento.')}
                        </DialogPrimitive.Description>
                        <div className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-justify-center imcrm-gap-2">
                            {!gone && (
                                <Button type="button" className="imcrm-h-10 imcrm-gap-1.5" disabled={query.isFetching} onClick={() => void query.refetch()}>
                                    {query.isFetching && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
                                    {__('Reintentar')}
                                </Button>
                            )}
                            <Button type="button" variant={gone ? 'default' : 'outline'} className="imcrm-h-10 imcrm-gap-1.5" onClick={onClose}>
                                <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                {__('Volver a la lista')}
                            </Button>
                        </div>
                    </DialogPrimitive.Content>
                </div>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}
