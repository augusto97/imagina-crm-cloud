import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { __ } from '@/lib/i18n';

import './canvas.css';
import './phone.css';

/** Cuánto hay que bajarla con el dedo para que se cierre. */
const DISMISS_PX = 90;

/**
 * v0.1.522 — Una hoja que sale desde abajo. El `Sheet` de la app sólo sale de
 * los costados, así que ésta va sobre el diálogo de Radix (que ya atrapa el
 * foco, cierra con Escape y con el fondo). El portal la saca de `.afx`: por eso
 * lleva la clase ella misma.
 */
export function PhoneSheet({
    open,
    onClose,
    title,
    hint,
    testId,
    keepFocus,
    children,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    hint?: string;
    testId?: string;
    /** Al cerrar, ¿el foco se queda donde lo ponga la pantalla? (se eligió algo que abre otra cosa) */
    keepFocus?: () => boolean;
    children: React.ReactNode;
}): JSX.Element {
    const ref = useRef<HTMLDivElement | null>(null);
    const keyboard = useKeyboardHeight(open);
    const opener = useRef<HTMLElement | null>(null);
    const from = useRef<number | null>(null);

    const move = (y: number): void => {
        if (ref.current) ref.current.style.transform = y > 0 ? `translateY(${y}px)` : '';
    };
    const release = (e: React.PointerEvent, commit: boolean): void => {
        if (from.current === null) return;
        const dy = e.clientY - from.current;
        from.current = null;
        if (ref.current) ref.current.dataset.pulling = 'false';
        if (commit && dy > DISMISS_PX) onClose();
        else move(0);
    };

    return (
        <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
            <Dialog.Portal>
                <Dialog.Overlay className="afx-ph-veil" />
                <Dialog.Content
                    ref={ref}
                    className="afx afx-ph-sheet"
                    style={{ '--kb': `${keyboard}px` } as React.CSSProperties}
                    data-kb={keyboard > 0}
                    aria-modal
                    aria-describedby={undefined}
                    data-testid={testId}
                    onOpenAutoFocus={(e) => {
                        // Con el dedo, el foco va a la hoja y no al buscador: abrir el teclado de una taparía los pasos.
                        e.preventDefault();
                        opener.current = document.activeElement as HTMLElement | null;
                        ref.current?.focus({ preventScroll: true });
                    }}
                    onCloseAutoFocus={(e) => {
                        // Radix lo devuelve a su propio botón, y aquí no hay: se vuelve al que la abrió.
                        e.preventDefault();
                        if (!keepFocus?.()) opener.current?.focus({ preventScroll: true });
                    }}
                >
                    <div
                        className="afx-ph-sheet-h"
                        onPointerDown={(e) => {
                            if (e.button !== 0 || (e.target as Element).closest('button')) return;
                            from.current = e.clientY;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            if (ref.current) ref.current.dataset.pulling = 'true';
                        }}
                        onPointerMove={(e) => {
                            if (from.current !== null) move(e.clientY - from.current);
                        }}
                        onPointerUp={(e) => release(e, true)}
                        onPointerCancel={(e) => release(e, false)}
                    >
                        <i aria-hidden />
                        <span className="afx-tx">
                            <Dialog.Title className="afx-ph-sheet-t">{title}</Dialog.Title>
                            {hint && <span className="afx-ph-sheet-s">{hint}</span>}
                        </span>
                        <Dialog.Close className="afx-ph-x" aria-label={__('Cerrar')}>
                            <X size={20} aria-hidden />
                        </Dialog.Close>
                    </div>
                    {children}
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

/** Lo que tapa el teclado del teléfono: lo que está fijo abajo no sube solo. */
function useKeyboardHeight(active: boolean): number {
    const [height, setHeight] = useState(0);
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv || !active) return;
        const measure = (): void => {
            // Acercar con dos dedos también achica el área visible: eso no es el teclado.
            const covered = vv.scale > 1.05 ? 0 : Math.round(window.innerHeight - vv.height - vv.offsetTop);
            setHeight(covered > 80 ? covered : 0);
        };
        measure();
        vv.addEventListener('resize', measure);
        vv.addEventListener('scroll', measure);
        return () => {
            vv.removeEventListener('resize', measure);
            vv.removeEventListener('scroll', measure);
        };
    }, [active]);
    return height;
}
