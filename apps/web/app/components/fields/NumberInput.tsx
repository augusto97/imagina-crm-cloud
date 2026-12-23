import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type InputHTMLAttributes } from 'react';

import { Input } from '@/components/ui/input';
import { __, sprintf } from '@/lib/i18n';
import { numberEditText, numberRestText, readNumberText } from '@/lib/numberText';
import { cn } from '@/lib/utils';

type NativeProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onInvalid' | 'type' | 'inputMode' | 'onBlur' | 'defaultValue'>;

interface NumberInputProps extends NativeProps {
    /** El número guardado. Un texto es algo que se escribió y no se entendió: se muestra tal cual, con el aviso. */
    value: unknown;
    /** Cada vez que lo escrito se entiende (`null` = vacío). */
    onChange: (value: number | null) => void;
    /**
     * Lo escrito no es un número: quien guarda decide qué hacer con ese texto,
     * pero no puede quedarse con el número de antes como si nada.
     */
    onInvalid: (text: string) => void;
    /** Se terminó de escribir (Enter o salir) y lo escrito se entiende. */
    onDone?: () => void;
}

/** Un trozo que todavía no dice nada («-», «$», «(»): no se avisa mientras se escribe. */
const PARTIAL_RE = /^[^\d]*$/;

/**
 * v0.1.525 — Un número escrito a mano (número, moneda, porcentaje) con el
 * formato de la empresa. Es un cuadro de TEXTO: acepta «1.250.000,50»,
 * «$ 1.500.000» o «1,5», al salir muestra cómo quedó leído y, si no se
 * entiende, lo dice en vez de guardar otra cosa.
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
    { value, onChange, onInvalid, onDone, onFocus, onKeyDown, className, ...rest },
    ref,
) {
    const input = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => input.current!, []);
    const errorId = useId();
    const focused = useRef(false);
    /** Con qué valor se empezó a editar: Esc sobre algo que no se entiende vuelve a él. */
    const before = useRef<unknown>(value);
    const [text, setText] = useState(() => numberRestText(value));
    const [invalid, setInvalid] = useState(() => isUnreadable(numberRestText(value)));

    // Lo que llega de afuera se muestra, salvo mientras se está escribiendo.
    useEffect(() => {
        if (focused.current) return;
        const next = numberRestText(value);
        setText(next);
        setInvalid(isUnreadable(next));
    }, [value]);

    const message = invalid ? sprintf(__('«%s» no es un número. Escríbelo como %s.'), text.trim(), numberRestText(1234.5)) : '';
    // Dentro de un formulario, el navegador no deja enviarlo así.
    useEffect(() => {
        input.current?.setCustomValidity(message);
    }, [message]);

    /** `true` si lo escrito se entiende (y quedó mostrado con el formato de la empresa). */
    const settle = (): boolean => {
        if (isUnreadable(text)) {
            setInvalid(true);
            if (PARTIAL_RE.test(text)) onInvalid(text.trim());
            return false;
        }
        const n = readNumberText(text);
        setText(numberRestText(n));
        setInvalid(false);
        return true;
    };

    return (
        <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
            <Input
                {...rest}
                ref={input}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={text}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? errorId : rest['aria-describedby']}
                onFocus={(e) => {
                    focused.current = true;
                    before.current = typeof value === 'string' ? null : value;
                    // Se edita sin miles: a «1.500» agregarle un cero daba «1.5000», que se
                    // lee 1,5. Directo en el DOM también: si lo cambia React al dibujar, se
                    // pierde lo que quien monta el control haya seleccionado.
                    if (typeof value === 'number') {
                        const editable = numberEditText(value);
                        e.currentTarget.value = editable;
                        setText(editable);
                    }
                    onFocus?.(e);
                }}
                onChange={(e) => {
                    const next = e.target.value;
                    setText(next);
                    if (next.trim() === '') {
                        setInvalid(false);
                        onChange(null);
                        return;
                    }
                    const n = readNumberText(next);
                    if (n !== null) {
                        setInvalid(false);
                        onChange(n);
                    } else if (!PARTIAL_RE.test(next)) {
                        onInvalid(next.trim());
                    }
                }}
                onBlur={() => {
                    focused.current = false;
                    if (settle()) onDone?.();
                }}
                onKeyDown={(e) => {
                    onKeyDown?.(e);
                    if (e.defaultPrevented) return;
                    if (e.key === 'Enter') {
                        const ok = settle();
                        if (onDone || !ok) e.preventDefault();
                        if (ok) onDone?.();
                    } else if (e.key === 'Escape' && isUnreadable(text)) {
                        e.preventDefault();
                        const prev = before.current;
                        setText(numberRestText(prev));
                        setInvalid(false);
                        onChange(typeof prev === 'number' ? prev : null);
                        onDone?.();
                    } else if (e.key === 'Escape' && onDone) {
                        e.preventDefault();
                        if (settle()) onDone();
                    }
                }}
                className={cn('imcrm-tabular-nums', invalid && 'imcrm-border-destructive focus-visible:imcrm-ring-destructive', className)}
            />
            {invalid && (
                <span id={errorId} role="alert" className="imcrm-text-xs imcrm-text-destructive" data-testid="imcrm-number-error">
                    {message}
                </span>
            )}
        </div>
    );
});

function isUnreadable(text: string): boolean {
    return text.trim() !== '' && readNumberText(text) === null;
}
