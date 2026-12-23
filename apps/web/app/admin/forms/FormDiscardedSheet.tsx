import { useState } from 'react';
import { Loader2, ShieldAlert, Trash2, UserCheck } from 'lucide-react';
import { FORM_DISCARDED_KEEP_DAYS, type FormDiscardedDto, type FormDto } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatDate, formatDateTimeStr } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';

import { useFormDiscarded, useRemoveDiscarded, useRescueDiscarded } from './useForms';

/**
 * v0.1.521 (ADR-S125) — Las respuestas que el anti-robots apartó. Casi siempre
 * son robots; a veces es una persona a la que el navegador le completó el campo
 * trampa. Se guardan unos días para poder rescatarlas.
 */
export function FormDiscardedSheet({ open, onOpenChange, listId, form }: { open: boolean; onOpenChange: (o: boolean) => void; listId: number; form: FormDto }): JSX.Element {
    const discarded = useFormDiscarded(listId, open ? form.id : null);
    const rescue = useRescueDiscarded(listId, form.id);
    const remove = useRemoveDiscarded(listId, form.id);
    const confirm = useConfirm();
    const toast = useToast();
    const [busy, setBusy] = useState<number | null>(null);
    const rows = discarded.data ?? [];

    const onRescue = async (d: FormDiscardedDto): Promise<void> => {
        setBusy(d.id);
        try {
            const r = await rescue.mutateAsync(d.id);
            if (r.pending_confirmation) toast.success(__('Le enviamos el enlace para confirmar su correo.'), __('Entra a la lista cuando lo confirme.'));
            else toast.success(__('Ya está en la lista, como una respuesta más.'));
        } catch (err) {
            toast.error(__('No se pudo rescatar'), err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(null);
        }
    };
    const onRemove = async (d: FormDiscardedDto | null): Promise<void> => {
        const ok = await confirm({
            title: d ? __('¿Borrar esta respuesta?') : __('¿Borrar todas las respuestas apartadas?'),
            description: __('No se puede deshacer. Los archivos que traía también se borran.'),
            confirmLabel: d ? __('Borrar') : __('Borrar todas'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await remove.mutateAsync(d?.id ?? null);
        } catch (err) {
            toast.error(__('No se pudo borrar'), err instanceof Error ? err.message : String(err));
        }
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="sm:imcrm-w-[600px]" data-testid="form-discarded">
                <SheetHeader>
                    <div className="imcrm-min-w-0 imcrm-pr-8">
                        <SheetTitle className="imcrm-flex imcrm-items-center imcrm-gap-2">
                            <ShieldAlert className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                            <span className="imcrm-truncate">
                                {__('Respuestas apartadas')} · {form.name}
                            </span>
                        </SheetTitle>
                        <SheetDescription>
                            {__('Llenaron un campo que una persona no ve: casi siempre son robots. Si reconoces una real, rescátala. Se borran solas a los %s días.').replace('%s', String(FORM_DISCARDED_KEEP_DAYS))}
                        </SheetDescription>
                    </div>
                </SheetHeader>
                <SheetBody className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                    {discarded.isLoading ? (
                        <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                            <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />
                            {__('Cargando…')}
                        </p>
                    ) : loadFailed(discarded) ? (
                        <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudieron cargar las respuestas apartadas.')}</p>
                    ) : rows.length === 0 ? (
                        <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-px-4 imcrm-py-8 imcrm-text-center" data-testid="form-discarded-empty">
                            <p className="imcrm-text-sm imcrm-font-medium">{__('No hay respuestas apartadas')}</p>
                            <p className="imcrm-mx-auto imcrm-mt-1 imcrm-max-w-sm imcrm-text-xs imcrm-text-muted-foreground">{__('Todo lo que enviaron las personas está en la lista.')}</p>
                        </div>
                    ) : (
                        <>
                            <ul className="imcrm-m-0 imcrm-flex imcrm-list-none imcrm-flex-col imcrm-gap-3 imcrm-p-0">
                                {rows.map((d) => (
                                    <li key={d.id} className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4" data-discarded={d.id}>
                                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-justify-between imcrm-gap-x-3 imcrm-gap-y-1">
                                            <p className="imcrm-m-0 imcrm-text-sm imcrm-font-medium">{formatDateTimeStr(d.created_at)}</p>
                                            <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">{__('Se borra el %s').replace('%s', formatDate(parseUtcDate(d.expires_at)))}</p>
                                        </div>
                                        <dl className="imcrm-m-0 imcrm-grid imcrm-gap-x-4 imcrm-gap-y-2 sm:imcrm-grid-cols-2">
                                            {d.answers.map((a, i) => (
                                                <div key={i} className="imcrm-min-w-0">
                                                    <dt className="imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground" title={a.question}>
                                                        {a.question}
                                                    </dt>
                                                    <dd className="imcrm-m-0 imcrm-line-clamp-4 imcrm-whitespace-pre-line imcrm-text-sm [overflow-wrap:anywhere]">{a.answer}</dd>
                                                </div>
                                            ))}
                                        </dl>
                                        <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground [overflow-wrap:anywhere]">
                                            {__('En el campo oculto decía: «%s».').replace('%s', d.trap)}
                                            {d.page_url && !d.page_url.includes('/public/f/') && <> {__('Se envió desde %s').replace('%s', d.page_url)}</>}
                                        </p>
                                        <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                                            <Button size="sm" className="imcrm-gap-1.5" disabled={rescue.isPending} onClick={() => void onRescue(d)} data-testid="form-discarded-rescue">
                                                {busy === d.id ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden /> : <UserCheck className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                                                {__('Rescatar')}
                                            </Button>
                                            <Button variant="ghost" size="sm" className="imcrm-gap-1.5" disabled={remove.isPending || busy === d.id} onClick={() => void onRemove(d)} data-testid="form-discarded-remove">
                                                <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                                {__('Borrar')}
                                            </Button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                            {rows.length > 1 && (
                                <Button variant="outline" size="sm" className="imcrm-gap-1.5 imcrm-self-start" disabled={remove.isPending || busy !== null} onClick={() => void onRemove(null)} data-testid="form-discarded-clear">
                                    <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                    {__('Borrar todas')}
                                </Button>
                            )}
                        </>
                    )}
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}
