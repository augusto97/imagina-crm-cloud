import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';

import { MentionAutocomplete } from '@/admin/comments/MentionAutocomplete';
import { Textarea, type TextareaProps } from '@/components/ui/textarea';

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
}

/**
 * La caja de escribir un comentario, con las @menciones: la usan el composer de
 * la ficha clásica, el de la diseñada y las respuestas de un hilo.
 *
 * v0.1.525 — la ficha diseñada usaba un cuadro de texto pelado: al escribir
 * «@Ana» no aparecía nadie para elegir y el aviso nunca salía.
 */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, MentionTextareaProps>(function MentionTextarea(
    { value, onChange, onSubmit, onEscape, menu = 'below', ...rest },
    ref,
) {
    const area = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => area.current!, []);
    const [cursor, setCursor] = useState(0);
    /** El «@» que se descartó con Esc: no se vuelve a ofrecer en ese mismo lugar. */
    const [dismissed, setDismissed] = useState<number | null>(null);

    const token = useMemo(() => {
        const t = mentionTokenAt(value, cursor);
        return t !== null && t.start !== dismissed ? t : null;
    }, [value, cursor, dismissed]);

    const track = (el: HTMLTextAreaElement): void => setCursor(el.selectionStart ?? el.value.length);

    return (
        <div className="imcrm-relative">
            <Textarea
                {...rest}
                ref={area}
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
