import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { AlignLeft, Check, Dot, Loader2 } from 'lucide-react';
import { PRESENCE_DESCRIPTION, type RichDoc } from '@imagina-base/shared';

import { useDescriptionMentions } from '@/admin/comments/useMissedMentions';
import { Button } from '@/components/ui/button';
import { useListFeatures } from '@/hooks/useListFeatures';
import { useRecordDescription } from '@/hooks/useRecordDescription';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { DescriptionBusyNotice } from '../presence/PresenceMark';
import { useEditPresence, useOpenRecord } from '../presence/RecordPresence';
import { DescriptionConflictNotice } from './DescriptionConflictNotice';
import type { DescriptionDraft } from './descriptionDraft';

// El motor del editor pesa (~100 KB gz): sólo se descarga al abrir una ficha,
// nunca al cargar la tabla.
const DescriptionEditor = lazy(() =>
    import('./DescriptionEditor').then((m) => ({ default: m.DescriptionEditor })),
);

interface RecordDescriptionProps {
    listKey: string | number;
    /** Slug de la lista (para el selector de registro a mencionar). */
    listSlug?: string;
    recordId: number;
    /** Sin permiso de edición el documento se ve, pero no se toca. */
    editable: boolean;
    className?: string;
    /**
     * v0.1.234 — `block`: el título con el mismo estilo que el resto de los
     * bloques de la ficha diseñada (en vez de la etiqueta en mayúsculas).
     */
    heading?: 'label' | 'block';
    /**
     * v0.1.420 — Lo que se escribe y todavía no se guardó (`useDescriptionDraft`).
     * Lo crea quien guarda: el modal y la página del registro, con «Guardar
     * cambios»; la ficha diseñada, sola. v0.1.525 — también sola, el borrador
     * vive en la ficha y no aquí: si el guardado falla o se cambia de pestaña,
     * lo escrito sigue estando.
     */
    draft: DescriptionDraft;
}

/**
 * Descripción del registro (v0.1.133) — el cuerpo tipo documento de la ficha,
 * como el de una tarea de ClickUp. Avisa su estado en una línea discreta.
 */
export function RecordDescription({
    listKey,
    listSlug,
    recordId,
    editable,
    className,
    heading = 'label',
    draft,
}: RecordDescriptionProps): JSX.Element {
    const { data, isLoading } = useRecordDescription(listKey, recordId);
    // v0.1.475 — sin subtareas en la lista, el menú «/» no ofrece crearlas.
    const features = useListFeatures(listKey);
    const server = data ?? null;
    const { sync, mark, adopt, unsavedDoc, dirty, epoch, state } = draft;
    // ADR-S128 — quién más la está editando: se dice ANTES de escribir encima.
    const presence = useEditPresence(PRESENCE_DESCRIPTION);
    const [focused, setFocused] = useState(false);

    /**
     * Lo que llega del servidor (la primera carga, el refresco de un dato
     * vencido, el cambio de otra persona) se muestra SÓLO si aquí no hay nada
     * sin guardar. Antes el editor se quedaba con la primera versión que vio
     * —a veces la del caché, ya vieja— y el guardado siguiente borraba lo que
     * había escrito la otra persona. (v0.1.525)
     */
    const [reseed, setReseed] = useState(0);
    useEffect(() => {
        if (isLoading) return;
        if (sync(server)) setReseed((n) => n + 1);
    }, [server, isLoading, dirty, epoch, sync]);

    // ADR-S128 — mencionó a alguien que no puede ver el registro: se dice al escribirlo.
    const checkMentions = useDescriptionMentions(useOpenRecord()?.listId, recordId);
    const savedDoc = useRef(server);
    savedDoc.current = server;

    const handleChange = useCallback(
        (doc: JSONContent | null, fromUser: boolean) => {
            // Normalización del editor al cargar (no la escribió nadie): se
            // adopta como nueva referencia y NO se guarda — sin esto, abrir
            // una ficha mandaba `null` y BORRABA la descripción que había.
            if (fromUser) {
                mark(doc);
                checkMentions(doc as RichDoc | null, savedDoc.current);
            } else adopt(doc);
        },
        [mark, adopt, checkMentions],
    );

    // Sola, avisa «Guardado» recién cuando guardó algo.
    const savedOnce = useRef(false);
    if (state === 'saving') savedOnce.current = true;

    const pending = unsavedDoc();
    const status =
        draft.saving
            ? { icon: Loader2, text: __('Guardando…'), spin: true }
            : state === 'unsaved'
                ? { icon: Dot, text: __('Sin guardar'), spin: false }
                : draft.auto && savedOnce.current
                    ? { icon: Check, text: __('Guardado'), spin: false }
                    : null;

    // Quien sólo puede mirar no necesita un «Descripción» con nada debajo (el
    // bloque de la ficha diseñada sí se queda: el editor lo muestra para ubicarlo).
    if (!editable && heading !== 'block' && !isLoading && server === null) return <></>;

    return (
        <section className={cn('imcrm-relative', className)} data-imcrm-description>
            <div className="imcrm-mb-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1">
                {heading === 'block' ? (
                    <h3 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-[13px] imcrm-font-semibold imcrm-tracking-tight imcrm-text-foreground">
                        <AlignLeft className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-muted-foreground" aria-hidden />
                        {__('Descripción')}
                    </h3>
                ) : (
                    <h3 className="imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                        {__('Descripción')}
                    </h3>
                )}
                {status !== null && (
                    <span className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-[11px] imcrm-text-muted-foreground" data-testid="imcrm-description-status">
                        <status.icon
                            className={cn('imcrm-h-3 imcrm-w-3', status.spin && 'imcrm-animate-spin')}
                            aria-hidden
                        />
                        {status.text}
                    </span>
                )}
                {editable && draft.conflict === null && <DescriptionBusyNotice people={presence.others} mine={focused || dirty} />}
                {draft.error !== null && draft.conflict === null && (
                    <span className="imcrm-text-[11px] imcrm-text-destructive" role="alert">
                        {__('No se pudo guardar')}: {draft.error}
                    </span>
                )}
                {draft.auto && state === 'unsaved' && draft.conflict === null && (
                    <Button variant="outline" size="sm" className="imcrm-h-7 imcrm-px-2 imcrm-text-xs" onClick={() => void draft.retry()}>
                        {__('Reintentar')}
                    </Button>
                )}
            </div>

            {draft.conflict !== null && <DescriptionConflictNotice draft={draft} conflict={draft.conflict} recordId={recordId} />}

            {isLoading ? (
                <div className="imcrm-h-16 imcrm-animate-pulse imcrm-rounded-md imcrm-bg-muted/60" />
            ) : (
                <Suspense fallback={<div className="imcrm-h-16" />}>
                    <div
                        onFocus={(e) => {
                            presence.bind.onFocus?.(e);
                            setFocused(true);
                        }}
                        onBlur={() => {
                            presence.bind.onBlur?.();
                            setFocused(false);
                        }}
                    >
                        <DescriptionEditor
                            key={`${recordId}:${epoch}`}
                            value={pending !== undefined ? pending : (server as JSONContent | null)}
                            reseed={reseed}
                            editable={editable}
                            listSlug={listSlug ?? (typeof listKey === 'string' ? listKey : undefined)}
                            recordId={recordId}
                            aiListKey={listKey}
                            allowSubtasks={features?.subtasks ?? true}
                            onChange={handleChange}
                            onBlurFlush={draft.auto ? () => void draft.flush() : undefined}
                        />
                    </div>
                </Suspense>
            )}
        </section>
    );
}
