import { Suspense, lazy, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { TriangleAlert } from 'lucide-react';
import { isEmptyRichDoc, richDocToPlainText, type RichDoc } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { copyText } from '@/lib/copyText';
import { __ } from '@/lib/i18n';

import { COPY_MAX, type DescriptionConflict, type DescriptionDraft } from './descriptionDraft';

const DescriptionEditor = lazy(() =>
    import('./DescriptionEditor').then((m) => ({ default: m.DescriptionEditor })),
);

/**
 * v0.1.525 — Otra persona guardó la descripción mientras ésta se editaba. No
 * se pisa ninguna de las dos: se avisa y se elige.
 */
export function DescriptionConflictNotice({
    draft,
    conflict,
    recordId,
}: {
    draft: DescriptionDraft;
    conflict: DescriptionConflict;
    recordId: number;
}): JSX.Element {
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const theirs = conflict.theirs;

    const run = async (work: () => Promise<unknown>): Promise<void> => {
        setBusy(true);
        try {
            await work();
        } finally {
            setBusy(false);
        }
    };
    const toggleTheirs = (): void => {
        if (theirs !== undefined) setOpen((v) => !v);
        // No se pudo leer al chocar: se vuelve a pedir.
        else void run(async () => setOpen(await draft.loadTheirs()));
    };
    const copyMine = async (): Promise<void> => {
        const mine = draft.unsavedDoc();
        try {
            await copyText(richDocToPlainText((mine ?? null) as RichDoc | null, COPY_MAX));
            toast.success(__('Tu texto quedó copiado'));
        } catch {
            toast.error(__('No se pudo copiar'), __('Selecciona el texto y cópialo a mano.'));
        }
    };

    return (
        <div
            role="alert"
            className="imcrm-mb-3 imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-md imcrm-border imcrm-border-warning/50 imcrm-bg-warning/10 imcrm-p-3 imcrm-text-sm"
            data-testid="imcrm-description-conflict"
        >
            <p className="imcrm-flex imcrm-items-start imcrm-gap-2">
                <TriangleAlert className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-warning" aria-hidden />
                <span>
                    <strong className="imcrm-font-semibold">{__('Otra persona cambió esta descripción mientras escribías.')}</strong>{' '}
                    {__('Lo tuyo sigue aquí, pero no se guardó para no borrar lo suyo. Elige con cuál te quedas.')}
                </span>
            </p>
            <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                <Button size="sm" variant="outline" className="imcrm-h-10 sm:imcrm-h-8" onClick={toggleTheirs} aria-expanded={open && theirs !== undefined} disabled={busy}>
                    {open && theirs !== undefined ? __('Ocultar la otra versión') : __('Ver la otra versión')}
                </Button>
                <Button size="sm" variant="outline" className="imcrm-h-10 sm:imcrm-h-8" onClick={() => void run(draft.keepMine)} disabled={busy}>
                    {__('Quedarme con la mía')}
                </Button>
                <Button size="sm" variant="outline" className="imcrm-h-10 sm:imcrm-h-8" onClick={() => void copyMine()}>
                    {__('Copiar lo mío')}
                </Button>
            </div>
            {open && theirs !== undefined && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3" data-testid="imcrm-description-theirs">
                    <p className="imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{__('La otra versión (la que está guardada)')}</p>
                    {isEmptyRichDoc(theirs) ? (
                        <p className="imcrm-text-muted-foreground">{__('Quedó sin texto: la otra persona borró la descripción.')}</p>
                    ) : (
                        <div className="imcrm-max-h-72 imcrm-overflow-y-auto">
                            <Suspense fallback={<div className="imcrm-h-12" />}>
                                <DescriptionEditor value={theirs as JSONContent | null} editable={false} recordId={recordId} onChange={() => undefined} />
                            </Suspense>
                        </div>
                    )}
                    <Button size="sm" variant="outline" className="imcrm-self-start imcrm-h-10 sm:imcrm-h-8" onClick={draft.takeTheirs}>
                        {__('Usar esta y descartar la mía')}
                    </Button>
                </div>
            )}
        </div>
    );
}
