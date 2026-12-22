import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    ChartNoAxesColumn,
    CopyPlus,
    GitCommitHorizontal,
    LayoutList,
    Minus,
    Moon,
    Play,
    Plus,
    Power,
    PowerOff,
    Sparkles,
    StickyNote,
    Sun,
    Trash2,
    Waypoints,
    Zap,
} from 'lucide-react';
import { readOnError, type AutomationActivity } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import type { ActionMeta, ActionSpec, TriggerConfig } from '@/types/automation';

import { canPlaceAt, excludedActionsAt, moveStep, parsePath, pathKey, type NodePath, type SeqPath } from '../actionsTree';
import { actionConditionCount, onErrorTitle, triggerMetaFor } from '../automationMeta';
import { useCamera, useCameraStore, type CameraStore } from './camera';
import { litBy } from './lit';
import {
    buildLayout,
    CARD_W,
    fitCamera,
    nearestSlot,
    NOTE_W,
    reveal,
    slotsOf,
    zoomAt,
    type Camera,
    type FlowLayout,
    type FlowView,
    type PlacedMoment,
    type PlacedNode,
    type PlacedWire,
    type Rect,
    type Slot,
    type WireTone,
} from './layout';
import { connectorKeyOf, iconOf, PreviewBody, StatusGlyph, StepTile, type StepMark } from './pieces';
import { StepPicker } from './StepPicker';
import { cardHeight, noteHeight, stepPreview, toneOf, triggerPreview, waitTitle, type PreviewContext, type StepPreview } from './stepPreview';
import type { Suggestion } from './suggest';
import type { DragHandle, StepDrag } from './useStepDrag';
import './canvas.css';

export interface FlowCanvasProps {
    view: FlowView;
    onViewChange: (v: FlowView) => void;
    actions: ActionSpec[];
    triggerType: string;
    triggerConfig: TriggerConfig;
    ctx: PreviewContext;
    catalog: ActionMeta[];
    /** `trigger`, la ruta de un paso, o nada. */
    selected: string | null;
    onSelect: (key: string | null) => void;
    /** Lo que le falta a cada paso (por ruta; `trigger` para el disparador). */
    issues: Record<string, string[]>;
    /** Sólo mirar: en «Probar» y en «Historial» no se agregan ni se mueven pasos. */
    readOnly: boolean;
    /** El resultado de cada paso (prueba o corrida); `null` = no se está viendo ninguno. */
    marks: Record<string, StepMark> | null;
    runningKey: string | null;
    activity: AutomationActivity | null;
    activityOn: boolean;
    /** `null` = todavía no hay actividad que mostrar (sin guardar). */
    onToggleActivity: (() => void) | null;
    suggestion: Suggestion | null;
    onDismissSuggestion: () => void;
    drag: DragHandle;
    onInsert: (seqPath: SeqPath, index: number, steps: ActionSpec[]) => void;
    onRemove: (path: NodePath) => void;
    onDuplicate: (path: NodePath) => void;
    onToggleDisabled: (path: NodePath) => void;
    onMove: (path: NodePath, dir: 1 | -1) => void;
    onEditNote: (path: NodePath) => void;
    onTest: () => void;
    onAskAi: (() => void) | null;
    /** Lo que va arriba al centro (la barra de la prueba, un aviso). */
    top?: React.ReactNode;
    /** Un botón en la esquina de arriba a la derecha, sobre el mapa pequeño. */
    corner?: React.ReactNode;
}

const LIGHT_LINE: Record<WireTone, string> = {
    teal: '#1393B3', blue: '#2F6BEB', violet: '#7C4DEB', green: '#1A9A55', amber: '#D97706', pink: '#D43C85', slate: '#A9B5C1',
    yes: '#1A9A55', no: '#64748B', case: '#2F6BEB', each: '#0D9488', fail: '#D97706',
};
const DARK_LINE: Record<WireTone, string> = { ...LIGHT_LINE, blue: '#5B8DF5', violet: '#9B78F2', slate: '#5B6B80', no: '#8694A8' };

/** Lo que se dibuja de un paso, en cualquiera de las vistas. */
interface NodeInfo {
    preview: StepPreview;
    spec: ActionSpec | null;
    number: string;
}

/** «Paso 2», «Paso 3 › Sí › 1»: para quien usa un lector de pantalla. */
function stepNumber(path: NodePath | null): string {
    if (!path) return __('Inicio');
    return sprintf(__('Paso %s'), path.filter((p) => typeof p === 'number').map((p) => Number(p) + 1).join('.'));
}

function onErrorText(spec: ActionSpec): string | null {
    const oe = readOnError(spec.on_error);
    if (oe.mode === 'stop') return null;
    return oe.mode === 'retry' ? sprintf(__('Reintenta %d'), oe.retries) : oe.mode === 'continue' ? __('Si falla, sigue') : null;
}

export function FlowCanvas(props: FlowCanvasProps): JSX.Element {
    const { actions, ctx, view, selected, marks, readOnly, drag } = props;
    const theme = useTheme();
    const line = theme.resolved === 'dark' ? DARK_LINE : LIGHT_LINE;
    const stageRef = useRef<HTMLDivElement | null>(null);
    const worldRef = useRef<HTMLDivElement | null>(null);
    const store = useCameraStore();
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [picker, setPicker] = useState<Slot | null>(null);
    const [hover, setHover] = useState<string | null>(null);
    const hoverTimer = useRef(0);
    const onHover = useCallback((key: string | null): void => {
        window.clearTimeout(hoverTimer.current);
        if (key === null) setHover(null);
        else hoverTimer.current = window.setTimeout(() => setHover(key), 260);
    }, []);
    useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

    // ── Qué se dibuja ───────────────────────────────────────────────
    const strip = marks !== null;
    const { layout, info } = useMemo(() => {
        const cache = new Map<string, NodeInfo>();
        const infoOf = (spec: ActionSpec | null, key: string): NodeInfo => {
            const hit = cache.get(key);
            if (hit) return hit;
            const made: NodeInfo = {
                spec,
                number: stepNumber(spec ? parsePath(key) : null),
                preview: spec ? stepPreview(spec, ctx) : triggerPreview(props.triggerType, props.triggerConfig, ctx),
            };
            cache.set(key, made);
            return made;
        };
        const l = buildLayout(view, {
            actions,
            fields: ctx.fields,
            toneOf,
            heightOf: (spec, key) => cardHeight(infoOf(spec, key).preview, strip),
            noteHeightOf: (spec) => noteHeight(spec.note),
            hintAt: props.suggestion && !readOnly ? [] : null,
        });
        for (const n of l.nodes) infoOf(n.spec, n.key);
        return { layout: l, info: cache };
    }, [actions, ctx, view, strip, readOnly, props.suggestion, props.triggerType, props.triggerConfig]);
    const layoutRef = useRef(layout);
    layoutRef.current = layout;

    // ── La cámara ───────────────────────────────────────────────────
    const ease = useCallback((on: boolean): void => {
        if (worldRef.current) worldRef.current.dataset.ease = String(on);
    }, []);
    const moveCamera = useCallback(
        (c: Camera, animated: boolean): void => {
            ease(animated);
            store.set(c);
        },
        [ease, store],
    );
    useLayoutEffect(() => {
        const apply = (): void => {
            const c = store.get();
            if (worldRef.current) worldRef.current.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.z})`;
            if (stageRef.current) {
                const step = 24 * (c.z < 0.5 ? c.z * 2 : c.z);
                stageRef.current.style.backgroundSize = `${step}px ${step}px`;
                stageRef.current.style.backgroundPosition = `${c.x}px ${c.y}px`;
            }
        };
        apply();
        return store.subscribe(apply);
    }, [store]);

    useLayoutEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        let left: number | null = null;
        const measure = (): void => {
            // Si se esconde la columna de la izquierda, el dibujo no salta: la cámara lo compensa.
            const now = el.getBoundingClientRect().left;
            if (left !== null && now !== left) {
                const c = store.get();
                moveCamera({ ...c, x: c.x + left - now }, false);
            }
            left = now;
            setSize({ w: el.clientWidth, h: el.clientHeight });
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [store, moveCamera]);

    // Al abrir, al cambiar de vista y al pasar a probar: el flujo entero si se lee;
    // si no, el principio (y siempre con el paso elegido a la vista).
    const hasTop = Boolean(props.top);
    const topPad = hasTop ? 78 : 34;
    // Lugar para las acciones rápidas: al lado de la tarjeta, o encima en las otras vistas.
    const room = useMemo(
        () => ({ t: (hasTop ? 70 : 24) + (view === 'cards' || readOnly ? 0 : 52), b: 92, x: view === 'cards' && !readOnly ? 76 : 28 }),
        [hasTop, view, readOnly],
    );
    const framed = useRef<string | null>(null);
    const selectedRef = useRef(selected);
    selectedRef.current = selected;
    useLayoutEffect(() => {
        const el = stageRef.current;
        const key = `${view}:${readOnly}`;
        if (!el || size.w === 0 || framed.current === key) return;
        const animated = framed.current !== null;
        framed.current = key;
        const l = layoutRef.current;
        const at = l.nodes.find((n) => n.key === selectedRef.current);
        const c = fitCamera(l.bounds, el.clientWidth, el.clientHeight, false, l.nodes[0], { t: topPad, b: 96, x: 36 });
        moveCamera(at ? reveal(c, at, el.clientWidth, el.clientHeight, room) : c, animated);
    }, [size, view, readOnly, topPad, room, moveCamera]);
    // La barra de arriba (un aviso, la prueba) no tapa el comienzo del flujo.
    useEffect(() => {
        const c = store.get();
        const y = layoutRef.current.bounds.y * c.z + c.y;
        if (topPad > 34 && y > -40 && y < topPad) moveCamera({ ...c, y: c.y + topPad - y }, true);
    }, [topPad, store, moveCamera]);
    const fit = useCallback((): void => moveCamera(fitCamera(layoutRef.current.bounds, size.w, size.h, true), true), [moveCamera, size]);

    // El paso elegido siempre queda a la vista (también cuando se abre el panel).
    const show = useCallback(
        (key: string | null): void => {
            const n = key === null ? undefined : layoutRef.current.nodes.find((x) => x.key === key);
            if (!n || size.w === 0) return;
            const c = store.get();
            const next = reveal(c, n, size.w, size.h, room);
            if (next !== c) moveCamera(next, true);
        },
        [store, moveCamera, size, room],
    );
    useEffect(() => show(selected), [selected, show]);
    useEffect(() => show(props.runningKey), [props.runningKey, show]);

    const zoomBy = useCallback(
        (k: number): void => moveCamera(zoomAt(store.get(), k, size.w / 2, size.h / 2), true),
        [moveCamera, store, size],
    );

    // Rueda: mueve; con Ctrl/⌘ (o el gesto de pellizco del trackpad) acerca.
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent): void => {
            if ((e.target as Element).closest?.('[data-scroll], [data-nowheel]') && !e.ctrlKey) return;
            e.preventDefault();
            const c = store.get();
            const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1;
            if (e.ctrlKey || e.metaKey) {
                const r = el.getBoundingClientRect();
                moveCamera(zoomAt(c, Math.exp(-e.deltaY * unit * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top), false);
                return;
            }
            const dx = (e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX) * unit;
            const dy = (e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY) * unit;
            moveCamera({ ...c, x: c.x - dx, y: c.y - dy }, false);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [store, moveCamera]);

    // Arrastrar el fondo mueve; con dos dedos, además acerca.
    const fingers = useRef(new Map<number, { x: number; y: number }>());
    const panned = useRef(false);
    const onStagePointerDown = (e: React.PointerEvent): void => {
        const target = e.target as Element;
        const free = !target.closest('button, input, a, [data-solid]');
        // Con el dedo se mueve el lienzo aunque se empiece sobre una tarjeta.
        if (!(free || e.button === 1 || (e.pointerType === 'touch' && !target.closest('[data-solid]')))) return;
        if (e.button === 1) e.preventDefault();
        if (fingers.current.size === 0) panned.current = false;
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (e.pointerType !== 'touch') stageRef.current?.setPointerCapture(e.pointerId);
        if (stageRef.current) stageRef.current.dataset.panning = 'true';
    };
    const onStagePointerMove = (e: React.PointerEvent): void => {
        const prev = fingers.current.get(e.pointerId);
        if (!prev) return;
        const now = { x: e.clientX, y: e.clientY };
        if (Math.hypot(now.x - prev.x, now.y - prev.y) > 3 || panned.current) panned.current = true;
        else return;
        const c = store.get();
        const others = [...fingers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
        fingers.current.set(e.pointerId, now);
        const other = others[0];
        if (!other) {
            moveCamera({ ...c, x: c.x + now.x - prev.x, y: c.y + now.y - prev.y }, false);
            return;
        }
        const r = stageRef.current!.getBoundingClientRect();
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        const mid = { x: (now.x + other.x) / 2 - r.left, y: (now.y + other.y) / 2 - r.top };
        const z = before > 0 ? zoomAt(c, after / before, mid.x, mid.y) : c;
        moveCamera({ ...z, x: z.x + (now.x - prev.x) / 2, y: z.y + (now.y - prev.y) / 2 }, false);
    };
    const endPan = (e: React.PointerEvent): void => {
        fingers.current.delete(e.pointerId);
        if (fingers.current.size === 0 && stageRef.current) stageRef.current.dataset.panning = 'false';
    };

    // ── Elegir, agregar y arrastrar ─────────────────────────────────
    const { onSelect, onInsert } = props;
    const select = useCallback(
        (key: string): void => {
            if (panned.current || drag.justDragged()) {
                panned.current = false;
                return;
            }
            setPicker(null);
            onSelect(key);
        },
        [onSelect, drag],
    );
    const openPicker = useCallback((slot: Slot): void => {
        if (panned.current) {
            panned.current = false;
            return;
        }
        setPicker((p) => (p?.key === slot.key ? null : slot));
    }, []);
    useEffect(() => setPicker(null), [view, readOnly, actions]);

    const locate = useCallback(
        (x: number, y: number, d: StepDrag): Slot | null => {
            const el = stageRef.current;
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const px = x - r.left;
            const py = y - r.top;
            if (px < 0 || py < 0 || px > r.width || py > r.height) return null;
            // Cerca del borde, el lienzo se corre solo.
            const c = store.get();
            const push = (v: number, max: number): number => (v < 56 ? (56 - v) / 5 : v > max - 56 ? (max - 56 - v) / 5 : 0);
            const dx = push(px, r.width);
            const dy = push(py, r.height);
            if (dx !== 0 || dy !== 0) moveCamera({ ...c, x: c.x + dx, y: c.y + dy }, false);
            const slots = slotsOf(layoutRef.current).filter((s) => allows(actions, d, s));
            return nearestSlot(slots, (px - c.x) / c.z, (py - c.y) / c.z, 150 / Math.max(0.6, c.z));
        },
        [actions, store, moveCamera],
    );
    const { setLocator } = drag;
    useEffect(() => {
        setLocator(readOnly ? null : locate);
        return () => setLocator(null);
    }, [setLocator, locate, readOnly]);
    const slotAllowed = useMemo(() => {
        const d = drag.active;
        return d ? new Set(slotsOf(layout).filter((s) => allows(actions, d, s)).map((s) => s.key)) : null;
    }, [drag.active, layout, actions]);

    // ── Teclado ─────────────────────────────────────────────────────
    const onKeyDown = (e: React.KeyboardEvent): void => {
        if (e.key === 'Escape') {
            if (picker) {
                setPicker(null);
                stageRef.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(picker.key)}"]`)?.focus();
            } else if (selected) onSelect(null);
            else return;
            e.stopPropagation();
            return;
        }
        if ((e.target as Element).closest('input, textarea, [contenteditable]')) return;
        const key = (e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key;
        const path = key ? parsePath(key) : null;
        if (path && !readOnly) {
            if (e.key === 'Delete' || e.key === 'Backspace') props.onRemove(path);
            else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) props.onMove(path, -1);
            else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) props.onMove(path, 1);
            else return;
            e.preventDefault();
            return;
        }
        if (e.key === '+' || e.key === '=') zoomBy(1.2);
        else if (e.key === '-') zoomBy(1 / 1.2);
        else if (e.key === '0') fit();
    };

    const counts = props.activityOn && !marks ? props.activity : null;

    return (
        <div
            ref={stageRef}
            className="afx afx-stage"
            data-testid="imcrm-flow-canvas"
            data-view={view}
            data-dragging={drag.active !== null}
            role="group"
            aria-label={__('Flujo de la automatización')}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={endPan}
            onPointerCancel={endPan}
            onClick={(e) => {
                if (e.target !== e.currentTarget && e.target !== worldRef.current) return;
                if (panned.current) {
                    panned.current = false;
                    return;
                }
                setPicker(null);
                onSelect(null);
            }}
            onKeyDown={onKeyDown}
        >
            <div ref={worldRef} className="afx-world">
                <Scene
                    layout={layout}
                    info={info}
                    line={line}
                    catalog={props.catalog}
                    triggerType={props.triggerType}
                    ctx={ctx}
                    selected={selected}
                    issues={props.issues}
                    marks={marks}
                    runningKey={props.runningKey}
                    readOnly={readOnly}
                    activity={counts}
                    openSlot={picker?.key ?? null}
                    dropSlot={drag.slotKey}
                    slotAllowed={slotAllowed}
                    dragging={drag.active?.from ? pathKey(drag.active.from) : null}
                    suggestion={readOnly ? null : props.suggestion}
                    onSelect={select}
                    onHover={view === 'map' ? onHover : null}
                    onOpenSlot={openPicker}
                    onDragStart={drag.begin}
                    onInsertSuggestion={(s) => onInsert([], actions.length, s.steps)}
                    onDismissSuggestion={props.onDismissSuggestion}
                    onEditNote={props.onEditNote}
                />
                {!readOnly && !drag.active && !picker && hover === null && <QuickActions {...props} layout={layout} store={store} />}
                {view === 'map' && !drag.active && !picker && (
                    <Peek nodeKey={hover ?? (marks && selected && marks[selected] ? selected : null)} layout={layout} info={info} store={store} height={size.h} catalog={props.catalog} triggerType={props.triggerType} marks={marks} />
                )}
            </div>

            {props.top}
            {props.corner && <div className="afx-corner">{props.corner}</div>}
            <MiniMap layout={layout} store={store} size={size} line={line} onMove={(c) => moveCamera(c, false)} />
            <Toolbar
                view={view}
                onViewChange={props.onViewChange}
                activityOn={props.activityOn}
                onToggleActivity={props.onToggleActivity}
                store={store}
                onZoom={zoomBy}
                onFit={fit}
                dark={theme.resolved === 'dark'}
                onToggleTheme={theme.toggle}
                compact={size.w < 620}
            />
            {picker && (
                <PickerAt
                    slot={picker}
                    layout={layout}
                    store={store}
                    size={size}
                    catalog={props.catalog}
                    onClose={() => setPicker(null)}
                    onPick={(spec) => {
                        setPicker(null);
                        onInsert(picker.seqPath, picker.index, [spec]);
                    }}
                    onAskAi={
                        props.onAskAi
                            ? () => {
                                  setPicker(null);
                                  props.onAskAi?.();
                              }
                            : null
                    }
                />
            )}
            {drag.ghost}
        </div>
    );
}

/** ¿Se puede soltar ahí? (lo que no cabe, dentro de sí mismo o donde ya está, no). */
function allows(actions: ActionSpec[], d: StepDrag, s: Slot): boolean {
    return d.from ? moveStep(actions, d.from, s.seqPath, s.index) !== null : canPlaceAt(d.spec, s.seqPath);
}

// ─────────────────────────────── El dibujo ───────────────────────────────

interface SceneProps {
    layout: FlowLayout;
    info: Map<string, NodeInfo>;
    line: Record<WireTone, string>;
    catalog: ActionMeta[];
    triggerType: string;
    ctx: PreviewContext;
    selected: string | null;
    issues: Record<string, string[]>;
    marks: Record<string, StepMark> | null;
    runningKey: string | null;
    readOnly: boolean;
    activity: AutomationActivity | null;
    openSlot: string | null;
    dropSlot: string | null;
    slotAllowed: Set<string> | null;
    dragging: string | null;
    suggestion: Suggestion | null;
    onSelect: (key: string) => void;
    onHover: ((key: string | null) => void) | null;
    onOpenSlot: (s: Slot) => void;
    onDragStart: DragHandle['begin'];
    onInsertSuggestion: (s: Suggestion) => void;
    onDismissSuggestion: () => void;
    onEditNote: (path: NodePath) => void;
}

/** ¿Algún paso que lo contiene está apagado? */
function insideDisabled(path: NodePath | null, info: Map<string, NodeInfo>): boolean {
    if (!path) return false;
    for (let i = path.length; i > 0; i -= 2) if (info.get(pathKey(path.slice(0, i)))?.spec?.disabled) return true;
    return false;
}

const Scene = memo(function Scene(p: SceneProps): JSX.Element {
    const { layout, info, marks, activity } = p;
    const max = activity ? Math.max(1, activity.runs, ...Object.values(activity.steps).map((s) => s.runs)) : 1;
    const runsOf = (w: PlacedWire): number | null => {
        if (!activity || !w.count) return null;
        return w.count.step !== undefined ? (activity.steps[w.count.step]?.runs ?? 0) : (activity.branches[w.count.branch!] ?? 0);
    };
    const lit = useMemo(() => (marks ? litBy(layout, marks) : null), [layout, marks]);
    const map = layout.view === 'map';
    // Sólo mirando no hay «Agregar un paso»: la línea sigue derecho por donde iría.
    const roots = p.readOnly ? layout.adds.filter((a) => a.root) : [];
    const toEnd = (w: PlacedWire): boolean => w.ghost && roots.some((a) => w.x2 >= a.x - 1 && w.x2 <= a.x + a.w + 1 && w.y2 >= a.y - 1 && w.y2 <= a.y + a.h + 1);
    const passes = p.readOnly ? layout.adds.filter((a) => !a.root) : [];
    return (
        <>
            {layout.boxes.map((b) => (
                <div key={b.key} className="afx-box" data-tone={b.tone} data-off={b.owner !== null && insideDisabled(parsePath(b.owner), info)} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
            ))}
            <svg className="afx-wires" aria-hidden>
                <defs>
                    {layout.wires.map((w, i) => (
                        <linearGradient key={w.key} id={`afx-g${i}`} gradientUnits="userSpaceOnUse" x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2}>
                            <stop offset="0" stopColor={p.line[w.from]} />
                            <stop offset="1" stopColor={p.line[w.to]} />
                        </linearGradient>
                    ))}
                </defs>
                {passes.map((a) => {
                    let d = `M ${a.x} ${a.y + a.h / 2} h ${a.w}`;
                    if (a.label) {
                        // Tarjetas: del último paso del camino (o de su nombre) al borde del cuadro.
                        const lane = pathKey(a.seqPath);
                        const box = layout.boxes.find((b) => b.key === `b:${lane}`);
                        const last = layout.nodes.find((n) => n.key === `${lane}.${a.index - 1}`);
                        const nested = layout.boxes.some((b) => b.owner === last?.key && b.tone !== 'fail');
                        const top = last ? (nested ? a.y : last.y + last.h) : (box?.y ?? a.y) + 12;
                        d = `M ${a.x + a.w / 2} ${top} V ${box && box.tone !== 'fail' ? box.y + box.h : top}`;
                    }
                    return <path key={a.key} d={d} stroke={p.line.slate} strokeWidth={map ? 4.5 : 3} opacity={(lit && !lit.through(pathKey(a.seqPath))) || activity ? 0.28 : 0.7} />;
                })}
                {layout.wires.map((w, i) => {
                    if (toEnd(w)) return null;
                    const runs = runsOf(w);
                    const walked = lit?.wire(w) ?? false;
                    const base = map ? 4.5 : 3;
                    const width = w.ghost ? base - 1 : runs !== null ? 2.5 + 8 * (runs / max) : walked ? base + 2 : base;
                    const faded = (marks !== null && !walked) || (runs === 0 && !w.ghost);
                    return (
                        <g key={w.key}>
                            <path d={w.d} stroke={`url(#afx-g${i})`} strokeWidth={width} strokeDasharray={w.ghost && !p.readOnly ? '2 8' : undefined} opacity={w.ghost ? (faded ? 0.28 : 0.7) : faded ? 0.28 : 1} style={{ transition: 'stroke-width .25s, opacity .25s' }} />
                            {walked && <path className="afx-flow" d={w.d} stroke="#fff" strokeWidth={3} opacity={0.85} />}
                        </g>
                    );
                })}
            </svg>
            {layout.moments.map((m) => (
                <MomentLabel key={m.key} moment={m} ctx={p.ctx} />
            ))}
            {layout.nodes.map((n) => {
                const it = info.get(n.key)!;
                const common = {
                    node: n,
                    info: it,
                    catalog: p.catalog,
                    triggerType: p.triggerType,
                    selected: p.selected === n.key,
                    issues: p.issues[n.key],
                    off: insideDisabled(n.path, info),
                    strip: marks !== null,
                    mark: marks?.[n.key],
                    running: p.runningKey === n.key,
                    dragging: p.dragging !== null && (n.key === p.dragging || n.key.startsWith(`${p.dragging}.`)),
                    draggable: !p.readOnly && n.path !== null,
                    onSelect: p.onSelect,
                    onHover: p.onHover,
                    onDragStart: p.onDragStart,
                };
                return map ? <MapShape key={n.key} {...common} /> : <StepCard key={n.key} {...common} />;
            })}
            {layout.notes.map((n) => {
                const note = info.get(n.key)?.spec?.note;
                return (
                    <button key={n.key} type="button" className="afx-note" style={{ left: n.x, top: n.y, height: n.h, width: NOTE_W }} onClick={() => p.onEditNote(n.path)} data-testid="imcrm-flow-note" title={note?.text}>
                        <span>{note?.text}</span>
                        {note?.by && <small>{note.by}</small>}
                    </button>
                );
            })}
            {layout.tags.map((t) => (
                <span key={t.key} className="afx-tag" data-tone={t.tone} style={{ left: t.x, top: t.y }}>
                    {t.text}
                    {activity && <b>{activity.branches[t.branch] ?? 0}</b>}
                </span>
            ))}
            {!p.readOnly &&
                layout.pluses.map((s) => (
                    <button
                        key={s.key}
                        type="button"
                        className="afx-plus"
                        style={{ left: s.x, top: s.y }}
                        data-slot={s.key}
                        data-target={p.dropSlot === s.key}
                        data-can={p.slotAllowed ? p.slotAllowed.has(s.key) : undefined}
                        aria-expanded={p.openSlot === s.key}
                        aria-haspopup="dialog"
                        aria-label={__('Agregar un paso aquí')}
                        title={__('Agregar un paso aquí')}
                        onClick={() => p.onOpenSlot(s)}
                        data-testid="imcrm-flow-plus"
                    >
                        <Plus size={15} strokeWidth={2.4} aria-hidden />
                    </button>
                ))}
            {!p.readOnly &&
                layout.adds.map((a) => {
                    const slot: Slot = { key: a.key, seqPath: a.seqPath, index: a.index, x: a.x + a.w / 2, y: a.y + a.h / 2 };
                    return (
                        <button
                            key={a.key}
                            type="button"
                            className="afx-add"
                            style={{ left: a.x, top: a.y, width: a.w, height: a.h }}
                            data-slot={a.key}
                            data-target={p.dropSlot === a.key}
                            data-can={p.slotAllowed ? p.slotAllowed.has(a.key) : undefined}
                            data-tour={a.root ? 'automation-add-action' : undefined}
                            aria-expanded={p.openSlot === a.key}
                            aria-haspopup="dialog"
                            aria-label={__('Agregar un paso')}
                            title={__('Agregar un paso')}
                            onClick={() => p.onOpenSlot(slot)}
                            data-testid="imcrm-flow-add"
                        >
                            <Plus size={a.label ? 16 : 20} aria-hidden />
                            {a.label && __('Agregar un paso')}
                        </button>
                    );
                })}
            {activity &&
                layout.counts.map((c) => {
                    const runs = activity.steps[c.step]?.runs ?? 0;
                    return (
                        <span key={c.key} className="afx-cnt" data-zero={runs === 0} style={{ left: c.x, top: c.y }}>
                            {runs}
                        </span>
                    );
                })}
            {layout.hint && p.suggestion && (
                <div className="afx-hint afx-in" style={{ left: layout.hint.x, top: layout.hint.y, width: layout.hint.w, height: layout.hint.h }} data-solid data-testid="imcrm-flow-suggestion">
                    <span className="afx-hint-k">
                        <Sparkles size={14} aria-hidden />
                        {__('Sugerencia')}
                    </span>
                    <p className="afx-hint-t" title={p.suggestion.text}>{p.suggestion.text}</p>
                    <span className="afx-hint-b">
                        <button type="button" onClick={() => p.onInsertSuggestion(p.suggestion!)}>{__('Agregar')}</button>
                        <button type="button" onClick={p.onDismissSuggestion}>{__('No, gracias')}</button>
                    </span>
                </div>
            )}
        </>
    );
});

function MomentLabel({ moment: m, ctx }: { moment: PlacedMoment; ctx: PreviewContext }): JSX.Element {
    const label = m.wait === null ? __('Al instante') : m.wait.type === 'wait_approval' ? __('Con la aprobación') : waitTitle(m.wait, ctx.fields);
    const later = m.wait?.type === 'wait' && /^\d/.test(label) ? sprintf(__('%s después'), label) : label;
    return (
        <>
            <div className="afx-rail" style={{ top: m.y + 2 }}>
                <b>{later}</b>
                <span>{m.wait === null ? __('Cuando empieza') : __('Después de esperar')}</span>
            </div>
            <div className="afx-rail-line" style={{ top: m.y + 22, height: m.len, opacity: m.last ? 0.35 : 1 }} />
        </>
    );
}

interface NodeViewProps {
    node: PlacedNode;
    info: NodeInfo;
    catalog: ActionMeta[];
    triggerType: string;
    selected: boolean;
    issues: string[] | undefined;
    off: boolean;
    strip: boolean;
    mark: StepMark | undefined;
    running: boolean;
    dragging: boolean;
    draggable: boolean;
    onSelect: (key: string) => void;
    onHover: ((key: string | null) => void) | null;
    onDragStart: DragHandle['begin'];
}

function dragOf(p: NodeViewProps): StepDrag | null {
    const { spec, path, tone } = p.node;
    if (!p.draggable || !spec || !path) return null;
    return { spec, from: path, label: p.info.preview.title, tone, icon: iconOf(spec), logo: connectorKeyOf(spec, p.catalog) };
}

function startDrag(p: NodeViewProps, e: React.PointerEvent): void {
    // Con el dedo, arrastrar mueve el lienzo (para mover un paso están las flechas del panel).
    if (e.pointerType === 'touch') return;
    const d = dragOf(p);
    if (d) p.onDragStart(e, d);
}

function describeNode(p: NodeViewProps): string {
    const { preview, number, spec } = p.info;
    return [
        number,
        `${preview.kind}: ${preview.title}`,
        p.mark?.text,
        spec?.disabled ? __('Apagado') : '',
        p.issues?.length ? `${__('Le falta algo')}: ${p.issues.join(' ')}` : '',
    ]
        .filter(Boolean)
        .join('. ');
}

function StepCard(p: NodeViewProps & { ghost?: boolean }): JSX.Element {
    const { node: n, info: it } = p;
    const { preview, spec } = it;
    const Icon = spec ? iconOf(spec) : triggerMetaFor(p.triggerType).icon;
    const conds = spec ? actionConditionCount(spec) : 0;
    const failText = spec ? onErrorText(spec) : null;
    const idle = !p.ghost && p.strip && (!p.mark || p.mark.status === 'idle') && n.path !== null;
    return (
        <div
            className="afx-nd"
            style={{ left: n.x, top: n.y, width: n.w, height: n.h }}
            data-key={p.ghost ? undefined : n.key}
            data-ini={spec === null}
            data-on={p.selected}
            data-bad={!!p.issues?.length || p.mark?.status === 'bad'}
            data-off={p.off || idle}
            data-run={p.running}
            data-drag={p.dragging}
            data-solid
            data-testid={p.ghost ? undefined : 'imcrm-flow-step'}
            data-type={spec?.type ?? 'trigger'}
            onPointerDown={(e) => startDrag(p, e)}
            // Toda la tarjeta elige el paso (con el teclado, el botón del encabezado).
            onClick={() => p.onSelect(n.key)}
        >
            <button type="button" className="afx-nd-h" tabIndex={p.ghost ? -1 : undefined} aria-label={describeNode(p)} aria-pressed={p.selected} data-tour={spec || p.ghost ? undefined : 'automation-trigger'}>
                {spec ? (
                    <StepTile tone={n.tone} icon={Icon} logo={connectorKeyOf(spec, p.catalog)} />
                ) : (
                    <span className="afx-tile" style={{ background: 'rgba(255,255,255,.2)' }} aria-hidden>
                        <Icon size={20} />
                    </span>
                )}
                <span className="afx-tx">
                    <span className="afx-k">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{preview.kind}</span>
                        {spec?.disabled && <span className="afx-chip">{__('Apagado')}</span>}
                        {conds > 0 && <span className="afx-chip" title={__('Sólo se hace si se cumple su condición')}>{__('Sólo si…')}</span>}
                        {failText && <span className="afx-chip" data-kind="fail" title={onErrorTitle(spec!)} data-testid="on-error-badge">{failText}</span>}
                    </span>
                    <span className="afx-t" title={preview.title.length > 60 ? preview.title : undefined}>{preview.title}</span>
                </span>
            </button>
            <PreviewBody preview={preview} />
            {p.strip && (
                <div className="afx-strip" data-status={p.running ? 'run' : (p.mark?.status ?? 'idle')} data-testid="imcrm-flow-mark">
                    {p.running ? <span className="afx-spin" style={{ width: 13, height: 13, border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: 99, flex: 'none' }} aria-hidden /> : <StatusGlyph status={p.mark?.status ?? 'idle'} />}
                    <span title={p.mark?.text}>{p.running ? __('Pasando por aquí…') : (p.mark?.text ?? (spec ? __('No pasó por aquí') : __('Empieza aquí')))}</span>
                </div>
            )}
            {!!p.issues?.length && (
                <span className="afx-badge" data-status="bad" title={p.issues.join(' ')} data-testid="imcrm-step-issues">!</span>
            )}
        </div>
    );
}

function MapShape(p: NodeViewProps): JSX.Element {
    const { node: n, info: it } = p;
    const { preview, spec } = it;
    const Icon = spec ? iconOf(spec) : triggerMetaFor(p.triggerType).icon;
    const logo = connectorKeyOf(spec, p.catalog);
    const form = !spec ? 'start' : spec.type === 'wait' || spec.type === 'wait_approval' ? 'wait' : spec.type === 'if_else' || spec.type === 'switch' || spec.type === 'stop_unless' ? 'decide' : 'step';
    const idle = p.strip && (!p.mark || p.mark.status === 'idle') && n.path !== null;
    const status = p.issues?.length ? 'bad' : p.strip ? p.mark?.status : undefined;
    return (
        <>
            <button
                type="button"
                className="afx-shape afx-fill"
                style={{ left: n.x, top: n.y, ...(logo ? { background: 'var(--card)' } : {}) }}
                data-key={n.key}
                data-tone={n.tone}
                data-form={form}
                data-on={p.selected}
                data-bad={!!p.issues?.length || p.mark?.status === 'bad'}
                data-off={p.off || idle}
                data-run={p.running}
                data-drag={p.dragging}
                data-solid
                data-testid="imcrm-flow-step"
                data-type={spec?.type ?? 'trigger'}
                data-tour={spec ? undefined : 'automation-trigger'}
                aria-label={describeNode(p)}
                aria-pressed={p.selected}
                onClick={() => p.onSelect(n.key)}
                onPointerDown={(e) => {
                    p.onHover?.(null);
                    startDrag(p, e);
                }}
                onPointerEnter={(e) => e.pointerType === 'mouse' && p.onHover?.(n.key)}
                onPointerLeave={() => p.onHover?.(null)}
                onBlur={() => p.onHover?.(null)}
            >
                {logo ? <StepTile tone={n.tone} icon={Icon} logo={logo} size={44} /> : <Icon size={38} strokeWidth={1.7} aria-hidden />}
            </button>
            {status && status !== 'idle' && (
                <span className="afx-badge" data-status={status} style={{ left: n.x + n.w - 15, top: n.y - 7, right: 'auto' }} title={p.issues?.join(' ') ?? p.mark?.text} data-testid={p.issues?.length ? 'imcrm-step-issues' : 'imcrm-flow-mark'}>
                    <StatusGlyph status={status} />
                </span>
            )}
            <span className="afx-cap" style={{ left: n.x + n.w / 2 - 75, top: n.y + n.h + 10, opacity: p.off || idle ? 0.7 : 1 }} aria-hidden>
                <b>{preview.title}</b>
                <span>{spec?.disabled ? __('Apagado') : p.strip && p.mark ? p.mark.text : preview.kind}</span>
            </span>
        </>
    );
}

const NOTHING = (): void => undefined;

/** Mapa: la tarjeta de una figura, con sus datos (al pasar el mouse, o la elegida en una prueba). */
function Peek({
    nodeKey,
    layout,
    info,
    store,
    height,
    catalog,
    triggerType,
    marks,
}: {
    nodeKey: string | null;
    layout: FlowLayout;
    info: Map<string, NodeInfo>;
    store: CameraStore;
    height: number;
    catalog: ActionMeta[];
    triggerType: string;
    marks: Record<string, StepMark> | null;
}): JSX.Element | null {
    const node = nodeKey === null ? undefined : layout.nodes.find((n) => n.key === nodeKey);
    const it = node && info.get(node.key);
    if (!node || !it) return null;
    const cam = store.get();
    const scale = Math.max(1, 1 / cam.z);
    const h = cardHeight(it.preview, marks !== null);
    const above = (node.y + node.h / 2) * cam.z + cam.y > height * 0.55;
    return (
        <div
            key={node.key}
            className="afx-peek"
            aria-hidden
            style={{ left: node.x + node.w / 2 - CARD_W / 2, top: above ? node.y - 16 - h : node.y + node.h + 16, transformOrigin: above ? '50% 100%' : '50% 0', scale: String(scale) }}
            data-testid="imcrm-flow-peek"
        >
            <StepCard
                node={{ ...node, x: 0, y: 0, w: CARD_W, h }}
                info={it}
                catalog={catalog}
                triggerType={triggerType}
                selected={false}
                issues={undefined}
                off={false}
                strip={marks !== null}
                mark={marks?.[node.key]}
                running={false}
                dragging={false}
                draggable={false}
                onSelect={NOTHING}
                onHover={null}
                onDragStart={NOTHING}
                ghost
            />
        </div>
    );
}

// ─────────────────────────── Las barras del lienzo ───────────────────────────

/** Junto al paso elegido: probar, nota, duplicar, apagar y quitar (moverlo es arrastrarlo, o Alt + flechas). */
function QuickActions(p: FlowCanvasProps & { layout: FlowLayout; store: CameraStore }): JSX.Element | null {
    const cam = useCamera(p.store);
    const node = p.layout.nodes.find((n) => n.key === p.selected);
    if (!node?.path || !node.spec) return null;
    const { path, spec } = node;
    const vertical = p.layout.view === 'cards';
    const scale = Math.min(1.7, Math.max(0.8, 1 / cam.z));
    const items: Array<{ icon: typeof Play; label: string; run: () => void; danger?: boolean; id: string }> = [
        { id: 'test', icon: Play, label: __('Probar'), run: p.onTest },
        { id: 'note', icon: StickyNote, label: spec.note ? __('Editar la nota') : __('Poner una nota'), run: () => p.onEditNote(path) },
        { id: 'duplicate', icon: CopyPlus, label: __('Duplicar'), run: () => p.onDuplicate(path) },
        { id: 'power', icon: spec.disabled ? Power : PowerOff, label: spec.disabled ? __('Encender este paso') : __('Apagar este paso'), run: () => p.onToggleDisabled(path) },
        { id: 'remove', icon: Trash2, label: __('Quitar'), run: () => p.onRemove(path), danger: true },
    ];
    const place: React.CSSProperties = vertical
        ? { left: node.x + node.w + 12, top: node.y, flexDirection: 'column', transformOrigin: '0 0' }
        : { left: node.x + node.w / 2, top: node.y - 12, transformOrigin: '50% 100%', translate: '-50% -100%' };
    return (
        <div className="afx-glass afx-tb afx-in" role="toolbar" aria-label={__('Acciones del paso')} aria-orientation={vertical ? 'vertical' : 'horizontal'} style={{ ...place, scale: String(scale), zIndex: 5, animation: 'none' }} data-solid data-testid="imcrm-flow-quick">
            {items.map(({ icon: Icon, ...a }) => (
                <button key={a.id} type="button" className="afx-ib" aria-label={a.label} title={a.label} data-danger={a.danger} onClick={a.run} data-testid={`imcrm-quick-${a.id}`}>
                    <Icon size={16} aria-hidden />
                </button>
            ))}
        </div>
    );
}

const VIEW_META: Array<{ id: FlowView; label: string; icon: typeof LayoutList; hint: string }> = [
    { id: 'cards', label: 'Tarjetas', icon: LayoutList, hint: 'De arriba a abajo, con los datos de cada paso' },
    { id: 'map', label: 'Mapa', icon: Waypoints, hint: 'La forma del flujo, de izquierda a derecha' },
    { id: 'moments', label: 'Momentos', icon: GitCommitHorizontal, hint: 'Qué pasa al instante y qué pasa días después' },
];

function Toolbar(p: {
    view: FlowView;
    onViewChange: (v: FlowView) => void;
    activityOn: boolean;
    onToggleActivity: (() => void) | null;
    store: CameraStore;
    onZoom: (k: number) => void;
    onFit: () => void;
    dark: boolean;
    onToggleTheme: () => void;
    compact: boolean;
}): JSX.Element {
    const cam = useCamera(p.store);
    return (
        <div className="afx-glass afx-tb" style={{ left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: 10 }} data-solid data-nowheel>
            <span role="radiogroup" aria-label={__('Cómo ver el flujo')} style={{ display: 'inline-flex', gap: 2 }} data-tour="automation-mode">
                {VIEW_META.map((v) => (
                    <button key={v.id} type="button" role="radio" aria-checked={p.view === v.id} className="afx-ib" data-text={!p.compact} title={p.compact ? __(v.label) : __(v.hint)} aria-label={__(v.label)} onClick={() => p.onViewChange(v.id)} data-testid={`imcrm-view-${v.id}`}>
                        <v.icon size={16} aria-hidden />
                        {!p.compact && __(v.label)}
                    </button>
                ))}
            </span>
            <i aria-hidden />
            <button
                type="button"
                className="afx-ib"
                data-text={!p.compact}
                aria-pressed={p.activityOn}
                aria-label={__('Actividad')}
                title={p.onToggleActivity ? __('Por dónde pasaron los registros en los últimos 30 días') : __('Aparece cuando la automatización ya corrió')}
                disabled={!p.onToggleActivity}
                onClick={p.onToggleActivity ?? undefined}
                data-testid="imcrm-flow-activity"
                data-tour="automation-activity"
            >
                <ChartNoAxesColumn size={16} aria-hidden />
                {!p.compact && __('Actividad')}
            </button>
            <i aria-hidden />
            <button type="button" className="afx-ib" aria-label={__('Alejar')} title={__('Alejar')} onClick={() => p.onZoom(1 / 1.2)}>
                <Minus size={16} aria-hidden />
            </button>
            <button type="button" className="afx-ib" style={{ minWidth: 50, fontVariantNumeric: 'tabular-nums' }} aria-label={sprintf(__('Tamaño: %d %%. Ver todo el flujo'), Math.round(cam.z * 100))} title={__('Ver todo el flujo')} onClick={p.onFit} data-testid="imcrm-flow-fit">
                {Math.round(cam.z * 100)}%
            </button>
            <button type="button" className="afx-ib" aria-label={__('Acercar')} title={__('Acercar')} onClick={() => p.onZoom(1.2)}>
                <Plus size={16} aria-hidden />
            </button>
            <i aria-hidden />
            <button type="button" className="afx-ib" aria-label={p.dark ? __('Modo claro') : __('Modo oscuro')} title={p.dark ? __('Modo claro') : __('Modo oscuro')} onClick={p.onToggleTheme}>
                {p.dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
            </button>
        </div>
    );
}

const MINI = { w: 168, h: 104 };

/** El mapa pequeño: aparece sólo cuando el flujo no entra en la pantalla. */
function MiniMap({ layout, store, size, line, onMove }: { layout: FlowLayout; store: CameraStore; size: { w: number; h: number }; line: Record<WireTone, string>; onMove: (c: Camera) => void }): JSX.Element | null {
    const cam = useCamera(store);
    const ref = useRef<SVGSVGElement | null>(null);
    const b = layout.bounds;
    const seen: Rect = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: size.w / cam.z, h: size.h / cam.z };
    const whole = b.x >= seen.x - 2 && b.y >= seen.y - 2 && b.x + b.w <= seen.x + seen.w + 2 && b.y + b.h <= seen.y + seen.h + 2;
    if (size.w < 1100 || whole || layout.nodes.length < 4) return null;
    const k = Math.min(MINI.w / b.w, MINI.h / b.h);
    const ox = (MINI.w - b.w * k) / 2 - b.x * k;
    const oy = (MINI.h - b.h * k) / 2 - b.y * k;
    const go = (e: React.PointerEvent): void => {
        const r = ref.current!.getBoundingClientRect();
        const wx = (e.clientX - r.left - ox) / k;
        const wy = (e.clientY - r.top - oy) / k;
        onMove({ ...cam, x: size.w / 2 - wx * cam.z, y: size.h / 2 - wy * cam.z });
    };
    return (
        <div
            className="afx-glass afx-mini"
            data-solid
            aria-hidden
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                go(e);
            }}
            onPointerMove={(e) => {
                if (e.buttons & 1) go(e);
            }}
        >
            <svg ref={ref} width={MINI.w} height={MINI.h}>
                {layout.boxes.map((x) => (
                    <rect key={x.key} x={x.x * k + ox} y={x.y * k + oy} width={x.w * k} height={x.h * k} rx={3} fill="var(--no)" />
                ))}
                {layout.nodes.map((n) => (
                    <rect key={n.key} x={n.x * k + ox} y={n.y * k + oy} width={Math.max(3, n.w * k)} height={Math.max(3, n.h * k)} rx={2} fill={line[n.tone]} />
                ))}
                <rect x={seen.x * k + ox} y={seen.y * k + oy} width={seen.w * k} height={seen.h * k} rx={4} fill="var(--halo)" stroke="#1393B3" strokeWidth={1.5} />
            </svg>
        </div>
    );
}

const PICK_W = 336;

/** El menú de pasos, pegado al «+» que lo abrió. */
function PickerAt({
    slot,
    layout,
    store,
    size,
    catalog,
    onClose,
    onPick,
    onAskAi,
}: {
    slot: Slot;
    layout: FlowLayout;
    store: CameraStore;
    size: { w: number; h: number };
    catalog: ActionMeta[];
    onClose: () => void;
    onPick: (spec: ActionSpec) => void;
    onAskAi: (() => void) | null;
}): JSX.Element {
    const cam = useCamera(store);
    const exclude = useMemo(() => excludedActionsAt(slot.seqPath), [slot]);
    const sx = slot.x * cam.z + cam.x;
    const sy = slot.y * cam.z + cam.y;
    const w = Math.min(PICK_W, size.w - 16);
    const h = Math.min(520, size.h - 24);
    const vertical = layout.view === 'cards';
    // Al costado del «+» si cabe; si no, del otro lado o encima.
    const room = 26;
    const left = vertical ? (sx + room + w <= size.w - 8 ? sx + room : sx - room - w >= 8 ? sx - room - w : Math.max(8, Math.min(size.w - w - 8, sx - w / 2))) : Math.max(8, Math.min(size.w - w - 8, sx - w / 2));
    const top = vertical ? Math.max(12, Math.min(size.h - h - 12, sy - h / 3)) : sy + room + h <= size.h - 12 ? sy + room : Math.max(12, sy - room - h);
    return (
        <div
            className="afx-glass afx-pick"
            style={{ left, top, width: w, maxHeight: h }}
            role="dialog"
            aria-label={__('Elegir el paso que sigue')}
            data-solid
            data-testid="imcrm-action-menu"
            onBlur={(e) => {
                // El foco se fue a otra parte de la pantalla: se cierra (como cualquier menú).
                const next = e.relatedTarget as Node | null;
                if (next && !e.currentTarget.contains(next) && !(next as Element).closest?.('[data-slot]')) onClose();
            }}
        >
            <StepPicker catalog={catalog} exclude={exclude} onPick={onPick} onAskAi={onAskAi} />
        </div>
    );
}

/** El resumen de «Actividad», arriba del lienzo. */
export function ActivityPill({ activity, changed }: { activity: AutomationActivity | null; changed: boolean }): JSX.Element {
    if (changed) {
        return (
            <div className="afx-glass afx-pill" data-tone="warn" role="status" data-solid data-testid="imcrm-activity-pill">
                {__('Cambiaste los pasos: los números son del flujo guardado. Vuelven a contar cuando guardes y corra.')}
            </div>
        );
    }
    return (
        <div className="afx-glass afx-pill" role="status" data-solid data-testid="imcrm-activity-pill">
            <Zap size={16} aria-hidden style={{ color: 'var(--br)', flex: 'none' }} />
            {!activity
                ? __('Contando por dónde pasaron los registros…')
                : activity.runs === 0
                  ? sprintf(__('No corrió en los últimos %d días.'), activity.days)
                  : [
                        sprintf(_n('Corrió %d vez en 30 días', 'Corrió %d veces en 30 días', activity.runs), activity.runs),
                        activity.failed > 0 ? sprintf(_n('%d falló', '%d fallaron', activity.failed), activity.failed) : null,
                        activity.waiting > 0 ? sprintf(__('%d esperando'), activity.waiting) : null,
                        activity.truncated ? __('se cuentan las más recientes') : null,
                    ]
                        .filter(Boolean)
                        .join(' · ')}
        </div>
    );
}
