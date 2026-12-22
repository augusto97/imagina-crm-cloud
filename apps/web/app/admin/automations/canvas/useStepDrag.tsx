import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

import type { ActionSpec } from '@/types/automation';

import type { NodePath } from '../actionsTree';
import { StepTile } from './pieces';
import type { Slot } from './layout';
import type { Tone } from './stepPreview';

/** Lo que se está arrastrando: un paso nuevo de la biblioteca o uno que ya está. */
export interface StepDrag {
    spec: ActionSpec;
    from: NodePath | null;
    label: string;
    tone: Tone;
    icon: LucideIcon;
    logo: string | null;
}

export interface DragHandle {
    active: StepDrag | null;
    slotKey: string | null;
    /** `pointerdown` sobre algo que se puede arrastrar (el click sigue siendo click). */
    begin: (e: React.PointerEvent, drag: StepDrag) => void;
    /** El lienzo dice qué lugar queda debajo del puntero. */
    setLocator: (fn: ((x: number, y: number, d: StepDrag) => Slot | null) | null) => void;
    /** ¿El click que llega es el final de un arrastre? */
    justDragged: () => boolean;
    ghost: JSX.Element | null;
}

const THRESHOLD = 6;

export function useStepDrag(onDrop: (d: StepDrag, slot: Slot) => void): DragHandle {
    const [active, setActive] = useState<StepDrag | null>(null);
    const [slotKey, setSlotKey] = useState<string | null>(null);
    const locator = useRef<((x: number, y: number, d: StepDrag) => Slot | null) | null>(null);
    const drop = useRef(onDrop);
    drop.current = onDrop;
    const ghostRef = useRef<HTMLDivElement | null>(null);
    const at = useRef({ x: 0, y: 0 });
    const stop = useRef<(() => void) | null>(null);
    const ended = useRef(0);

    useEffect(() => () => stop.current?.(), []);

    const begin = useCallback((e: React.PointerEvent, drag: StepDrag): void => {
        if (e.button !== 0) return;
        stop.current?.();
        const start = { x: e.clientX, y: e.clientY };
        let on = false;
        let slot: Slot | null = null;
        let raf = 0;
        const place = (): void => {
            if (ghostRef.current) ghostRef.current.style.transform = `translate(${at.current.x + 12}px, ${at.current.y + 10}px)`;
        };
        // Se busca el lugar en cada cuadro: el lienzo también se mueve solo cerca del borde.
        const tick = (): void => {
            slot = locator.current?.(at.current.x, at.current.y, drag) ?? null;
            setSlotKey(slot?.key ?? null);
            place();
            raf = requestAnimationFrame(tick);
        };
        const move = (ev: PointerEvent): void => {
            at.current = { x: ev.clientX, y: ev.clientY };
            if (!on && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > THRESHOLD) {
                on = true;
                setActive(drag);
                raf = requestAnimationFrame(tick);
            }
            if (on) ev.preventDefault();
        };
        const finish = (commit: boolean): void => {
            stop.current = null;
            cancelAnimationFrame(raf);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('keydown', key, true);
            if (!on) return;
            ended.current = Date.now();
            setActive(null);
            setSlotKey(null);
            if (commit && slot) drop.current(drag, slot);
        };
        const up = (): void => finish(true);
        const cancel = (): void => finish(false);
        const key = (ev: KeyboardEvent): void => {
            if (ev.key !== 'Escape' || !on) return;
            ev.stopPropagation();
            ev.preventDefault();
            finish(false);
        };
        stop.current = cancel;
        window.addEventListener('pointermove', move, { passive: false });
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('keydown', key, true);
    }, []);

    const setLocator = useCallback((fn: ((x: number, y: number, d: StepDrag) => Slot | null) | null): void => {
        locator.current = fn;
    }, []);
    const justDragged = useCallback((): boolean => Date.now() - ended.current < 250, []);

    return useMemo(
        () => ({
            active,
            slotKey,
            begin,
            setLocator,
            justDragged,
            ghost: active
                ? createPortal(
                      <div className="afx">
                          <div ref={ghostRef} className="afx-ghost" style={{ transform: `translate(${at.current.x + 12}px, ${at.current.y + 10}px)` }}>
                              <StepTile tone={active.tone} icon={active.icon} logo={active.logo} size={34} />
                              {active.label}
                          </div>
                      </div>,
                      document.body,
                  )
                : null,
        }),
        [active, slotKey, begin, setLocator, justDragged],
    );
}
