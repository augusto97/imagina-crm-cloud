import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { CommentVisibility } from '@imagina-base/shared';

import { MentionAutocomplete } from '@/admin/comments/MentionAutocomplete';
import { Textarea, type TextareaProps } from '@/components/ui/textarea';
import { useIsGuest } from '@/lib/guest';
import { cn } from '@/lib/utils';

import { mentionTokenAt } from './mentionToken';

interface MentionTextareaProps extends Omit<TextareaProps, 'value' | 'onChange' | 'onSubmit'> {
    value: string;
    onChange: (text: string) => void;
    /** Ctrl/⌘ + Enter. */
    onSubmit: () => void;
    /** Esc con el menú de menciones cerrado. */
    onEscape?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
    /** Dónde se abre el menú de menciones respecto de la caja. */
    menu?: 'above' | 'below';
    /** Quién leerá el comentario: las sugerencias avisan a quién no le llega. */
    audience?: CommentVisibility;
}

/**
 * La caja de escribir un comentario, con las @menciones: la usan el composer de
 * la ficha clásica, el de la diseñada y las respuestas de un hilo.
 *
 * v0.1.525 — la ficha diseñada usaba un cuadro de texto pelado: al escribir
 * «@Ana» no aparecía nadie para elegir y el aviso nunca salía.
 */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, MentionTextareaProps>(function MentionTextarea(
    { value, onChange, onSubmit, onEscape, menu = 'below', audience = 'internal', ...rest },
    ref,
) {
    const area = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => area.current!, []);
    const [cursor, setCursor] = useState(0);
    /** El «@» que se descartó con Esc: no se vuelve a ofrecer en ese mismo lugar. */
    const [dismissed, setDismissed] = useState<number | null>(null);

    // Una persona invitada no busca en el directorio del equipo: ofrecerle el
    // menú era mostrarle siempre «Sin resultados».
    const guest = useIsGuest();
    const token = useMemo(() => {
        if (guest) return null;
        const t = mentionTokenAt(value, cursor);
        return t !== null && t.start !== dismissed ? t : null;
    }, [value, cursor, dismissed, guest]);

    // Al abrirse para escribir (editar el último comentario, por ejemplo) quedaba
    // cortada por el borde de la ventana, con «Guardar» fuera de la vista.
    const { autoFocus } = rest;
    useEffect(() => {
        if (autoFocus) area.current?.scrollIntoView?.({ block: 'nearest' });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al montar
    }, []);

    const track = (el: HTMLTextAreaElement): void => setCursor(el.selectionStart ?? el.value.length);

    return (
        <div className="imcrm-relative">
            <Textarea
                {...rest}
                ref={area}
                className={cn('imcrm-scroll-mb-16 imcrm-scroll-mt-16', rest.className)}
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    track(e.target);
                    if (dismissed !== null && e.target.value[dismissed] !== '@') setDismissed(null);
                }}
                onKeyUp={(e) => track(e.currentTarget)}
                onClick={(e) => track(e.currentTarget)}
                onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        onSubmit();
                    } else if (e.key === 'Escape' && token === null) {
                        onEscape?.(e);
                    }
                }}
            />
            <MentionAutocomplete
                query={token?.query ?? ''}
                place={audience}
                anchor={token !== null ? { top: menu === 'above' ? 'bottom' : 'top', left: 8 } : null}
                onSelect={(user) => {
                    if (token === null) return;
                    const before = `${value.slice(0, token.start)}@${user.login} `;
                    onChange(before + value.slice(token.end));
                    setCursor(before.length);
                    requestAnimationFrame(() => {
                        area.current?.focus();
                        area.current?.setSelectionRange(before.length, before.length);
                    });
                }}
                onClose={() => setDismissed(token?.start ?? null)}
            />
        </div>
    );
});
