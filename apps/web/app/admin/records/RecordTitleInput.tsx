import { useEffect, useRef, useState } from 'react';

import { useFieldError } from '@/lib/fieldError';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { PresenceMark } from './presence/PresenceMark';
import { useEditPresence } from './presence/RecordPresence';

interface RecordTitleInputProps {
    /**
     * Campo que hace de título (primario, o el primer texto de la lista).
     * Si la lista no tiene ninguno, el título no se puede editar y se muestra
     * el texto que reciba `fallback`.
     */
    field: FieldEntity | undefined;
    /** Valor actual (el mismo `values` que edita el resto de la ficha). */
    value: unknown;
    onChange: (next: string) => void;
    /** Texto a mostrar cuando no hay campo de título (ej. "Registro #12"). */
    fallback: string;
    editable: boolean;
    className?: string;
    /** `true` en el alta: el campo arranca enfocado. */
    autoFocus?: boolean;
    /** Por qué no se pudo guardar el título (se muestra debajo, enlazado al cuadro). */
    error?: string;
}

/**
 * Título editable de la ficha del registro (v0.1.136).
 *
 * El título NO es un campo aparte: es la MISMA celda del campo primario, con
 * otra tipografía. Antes se mostraba de sólo lectura y para cambiar el nombre
 * había que bajar a la sección "Campos" — y en el alta directamente decía
 * "Nuevo registro" sin dejar escribirlo. Editar aquí escribe en ese campo (y la
 * fila de "Campos" lo refleja al instante, porque leen el mismo estado).
 */
export function RecordTitleInput({
    field,
    value,
    onChange,
    fallback,
    editable,
    className,
    autoFocus = false,
    error,
}: RecordTitleInputProps): JSX.Element {
    const text = typeof value === 'string' ? value : '';
    // Borrador local: escribir no puede depender de que el padre re-renderice.
    const [draft, setDraft] = useState(text);
    const focused = useRef(false);
    const { ref, errorId } = useFieldError<HTMLDivElement>(error);
    const presence = useEditPresence(field?.id);

    useEffect(() => {
        // Sólo se adopta el valor externo si no lo está tipeando el usuario
        // (cambio de registro, respuesta del servidor).
        if (!focused.current) setDraft(text);
    }, [text]);

    const base = cn('imcrm-text-2xl imcrm-font-bold imcrm-tracking-tight', className);

    if (field === undefined || !editable) {
        return (
            <h2 className={cn(base, 'imcrm-min-w-0 imcrm-break-words')}>{text !== '' ? text : fallback}</h2>
        );
    }

    const box = cn(
        base,
        'imcrm-m-0 imcrm-block imcrm-w-full imcrm-min-w-0 imcrm-whitespace-pre-wrap imcrm-break-words imcrm-rounded-md imcrm-border imcrm-border-solid imcrm-border-transparent imcrm-px-1.5 imcrm-py-0.5 [grid-area:1/1]',
    );
    return (
        <div ref={ref} {...presence.bind} className="imcrm-relative imcrm-min-w-0 imcrm-flex-1">
            <PresenceMark people={presence.others} className="imcrm-absolute imcrm-right-2 imcrm-top-0 imcrm--translate-y-1/2" />
            {/* ADR-S128 — crece con el texto (en el celular un título largo se
                cortaba en la primera línea): la copia invisible le da el alto. */}
            {/* El margen negativo compensa el relleno del cuadro: el texto queda
                alineado con lo de abajo. */}
            <div className="imcrm--mx-1.5 imcrm-grid imcrm-min-w-0">
                <span aria-hidden className={cn(box, 'imcrm-invisible')}>
                    {draft !== '' ? draft : field.label}
                </span>
                <textarea
                    rows={1}
                    value={draft}
                    autoFocus={autoFocus}
                    spellCheck={false}
                    data-imcrm-title-input=""
                    aria-label={field.label}
                    placeholder={field.label}
                    onFocus={() => {
                        focused.current = true;
                    }}
                    onBlur={() => {
                        focused.current = false;
                    }}
                    onKeyDown={(e) => {
                        // Un título es una sola línea: Enter guarda el formulario, como antes.
                        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                    }}
                    onChange={(e) => {
                        const next = e.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
                        setDraft(next);
                        onChange(next);
                    }}
                    className={cn(
                        box,
                        // Se ve como un título, no como un cuadro: sin borde ni
                        // fondo hasta que se lo toca.
                        'imcrm-resize-none imcrm-overflow-hidden imcrm-bg-transparent imcrm-outline-none imcrm-transition-colors',
                        'hover:imcrm-border-border focus:imcrm-border-ring focus:imcrm-bg-background',
                        'placeholder:imcrm-font-normal placeholder:imcrm-text-muted-foreground',
                    )}
                />
            </div>
            {error !== undefined && (
                <p id={errorId} role="alert" className="imcrm-mt-1 imcrm-text-xs imcrm-text-destructive">{error}</p>
            )}
        </div>
    );
}
