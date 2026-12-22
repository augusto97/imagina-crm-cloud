import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Plus, Sparkles } from 'lucide-react';
import type { AutomationActivity } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';
import type { ActionMeta, ActionSpec, TriggerConfig } from '@/types/automation';

import { excludedActionsAt, ifElseDepth, pathKey, type BranchKey, type NodePath, type SeqPath } from '../actionsTree';
import { actionConditionCount, onErrorBadge, onErrorTitle, triggerMetaFor } from '../automationMeta';
import { TRIGGER_KEY } from './layout';
import { branchesAlong, followOpen, placeText, stepNumber, takenBranches, visibleBranch, type OpenBranches } from './phone';
import { PhoneSheet } from './PhoneSheet';
import { connectorKeyOf, iconOf, PreviewBody, StatusGlyph, StepTile, type StepMark } from './pieces';
import { StepPicker } from './StepPicker';
import { branchesOf, stepPreview, toneOf, triggerPreview, type BranchTone, type FlowBranchInfo, type PreviewContext, type Tone } from './stepPreview';
import type { Suggestion } from './suggest';
import './canvas.css';
import './phone.css';

export interface PhoneFlowProps {
    actions: ActionSpec[];
    triggerType: string;
    triggerConfig: TriggerConfig;
    ctx: PreviewContext;
    catalog: ActionMeta[];
    /** Lo que le falta a cada paso (por ruta; `trigger` para el disparador). */
    issues: Record<string, string[]>;
    /** Viendo una prueba o una corrida: no se agregan pasos. */
    readOnly: boolean;
    marks: Record<string, StepMark> | null;
    runningKey: string | null;
    /** `null` = apagada. */
    activity: AutomationActivity | null;
    suggestion: Suggestion | null;
    onDismissSuggestion: () => void;
    selected: string | null;
    /** Tocar un paso lo abre a pantalla completa (lo hace la pantalla). */
    onSelect: (key: string) => void;
    onInsert: (seqPath: SeqPath, index: number, steps: ActionSpec[]) => void;
    onEditNote: (path: NodePath) => void;
    onAskAi: (() => void) | null;
    /** Cada vez que cambia (y es > 0) se abre el menú para agregar al final del flujo. */
    addAtEnd: number;
}

/** El lugar donde se va a poner un paso. */
interface Place {
    seqPath: SeqPath;
    index: number;
}

/** Lo que necesita cada pieza del dibujo, a cualquier profundidad. */
interface Scene extends Omit<PhoneFlowProps, 'activity'> {
    uid: string;
    /** Los números, sólo si se están mostrando (con una prueba a la vista, no). */
    counts: AutomationActivity | null;
    /** El paso con más corridas: el grosor de cada línea es en proporción. */
    max: number;
    open: OpenBranches;
    onOpen: (key: string, branch: BranchKey) => void;
    menuAt: string | null;
    onAdd: (at: Place) => void;
}

type WireTone = Tone | BranchTone;

const slotKey = (at: Place): string => `${pathKey(at.seqPath)}:${at.index}`;

/**
 * v0.1.522 — El flujo en el celular: una columna que se baja con el dedo (sin
 * acercar ni arrastrar), con las mismas tarjetas del lienzo. Los caminos no van
 * lado a lado, que en 360 px no se leen: un control arriba del recuadro elige
 * cuál se ve.
 */
export function PhoneFlow(p: PhoneFlowProps): JSX.Element {
    const { actions, ctx, marks, readOnly, runningKey, selected, onInsert, onAskAi } = p;
    const uid = useId();
    const rootRef = useRef<HTMLDivElement | null>(null);

    // ── Qué camino se ve en cada paso que decide ────────────────────
    const [seen, setSeen] = useState<{ actions: ActionSpec[]; open: OpenBranches }>({ actions, open: {} });
    let open = seen.open;
    if (seen.actions !== actions) {
        // Cambió el flujo: los caminos abiertos siguen a su paso (antes de pintar).
        open = followOpen(seen.actions, actions, seen.open);
        setSeen({ actions, open });
    }
    const reveal = (more: OpenBranches): void =>
        setSeen((s) => (Object.entries(more).every(([k, b]) => s.open[k] === b) ? s : { ...s, open: { ...s.open, ...more } }));
    // El paso elegido (o el que está pasando) puede estar en un camino que no se ve.
    useLayoutEffect(() => reveal(branchesAlong(selected)), [selected]);
    // Se compara por el contenido: así, con una prueba a la vista, igual se puede mirar el otro camino.
    const taken = JSON.stringify(takenBranches(actions, marks, runningKey));
    useLayoutEffect(() => reveal(JSON.parse(taken) as OpenBranches), [taken]);

    // Y se muestra. Si su camino recién se abre, la tarjeta aparece en el dibujo siguiente: se espera a tenerla.
    const wanted = useRef<{ key: string; block: ScrollLogicalPosition } | null>(null);
    useEffect(() => {
        wanted.current = selected === null ? null : { key: selected, block: 'nearest' };
    }, [selected]);
    useEffect(() => {
        if (runningKey !== null) wanted.current = { key: runningKey, block: 'center' };
    }, [runningKey]);
    useEffect(() => {
        const card = wanted.current && rootRef.current?.querySelector(`[data-key="${CSS.escape(wanted.current.key)}"]`);
        if (!wanted.current || !card) return;
        const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        card.scrollIntoView({ block: wanted.current.block, behavior: calm ? 'auto' : 'smooth' });
        wanted.current = null;
    });

    // ── El menú de pasos ────────────────────────────────────────────
    const [menu, setMenu] = useState<Place>({ seqPath: [], index: 0 });
    const [menuOpen, setMenuOpen] = useState(false);
    const picked = useRef(false);
    const openMenu = (at: Place): void => {
        picked.current = false;
        setMenu(at);
        setMenuOpen(true);
    };
    const exclude = useMemo(() => excludedActionsAt(menu.seqPath), [menu]);
    // Sólo cuando cambia: al volver a montarse (después de abrir un paso) no se abre solo.
    const lastAdd = useRef(p.addAtEnd);
    useEffect(() => {
        if (lastAdd.current === p.addAtEnd) return;
        lastAdd.current = p.addAtEnd;
        if (p.addAtEnd > 0 && !readOnly) openMenu({ seqPath: [], index: actions.length });
    }, [p.addAtEnd, readOnly, actions.length]);
    useEffect(() => {
        if (readOnly) setMenuOpen(false);
    }, [readOnly]);

    const counts = marks ? null : p.activity;
    const scene: Scene = {
        ...p,
        uid,
        counts,
        max: counts ? Math.max(1, counts.runs, ...Object.values(counts.steps).map((s) => s.runs)) : 1,
        open,
        onOpen: (key, branch) => reveal({ [key]: branch }),
        menuAt: menuOpen ? slotKey(menu) : null,
        onAdd: openMenu,
    };

    return (
        <div ref={rootRef} className="afx afx-ph" role="group" aria-label={__('Flujo de la automatización')} data-testid="imcrm-flow-phone">
            <div className="afx-ph-col">
                <Card s={scene} spec={null} path={null} off={false} depth={0} />
                <Sequence s={scene} seqPath={[]} steps={actions} before="teal" off={false} />
            </div>
            <PhoneSheet
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
                title={__('Agregar un paso')}
                hint={placeText(actions, menu.seqPath, menu.index, ctx)}
                testId="imcrm-action-menu"
                keepFocus={() => picked.current}
            >
                <StepPicker
                    catalog={p.catalog}
                    exclude={exclude}
                    onPick={(spec) => {
                        picked.current = true;
                        setMenuOpen(false);
                        onInsert(menu.seqPath, menu.index, [spec]);
                    }}
                    onAskAi={
                        onAskAi
                            ? () => {
                                  picked.current = true;
                                  setMenuOpen(false);
                                  // En el tick siguiente: abrir un diálogo mientras se cierra otro lo deja sin foco.
                                  window.setTimeout(onAskAi, 0);
                              }
                            : null
                    }
                />
            </PhoneSheet>
        </div>
    );
}

/** Los pasos de un camino, uno debajo del otro, y al final «Agregar un paso». */
function Sequence({ s, seqPath, steps, before, off }: { s: Scene; seqPath: SeqPath; steps: ActionSpec[]; before: WireTone; off: boolean }): JSX.Element {
    const root = seqPath.length === 0;
    const depth = ifElseDepth(seqPath);
    const parent = root ? TRIGGER_KEY : pathKey(seqPath.slice(0, -1));
    const last = steps[steps.length - 1];
    const end: Place = { seqPath, index: steps.length };
    return (
        <>
            {steps.map((spec, i) => {
                const path: NodePath = [...seqPath, i];
                const key = pathKey(path);
                const prev = steps[i - 1];
                return (
                    <Fragment key={key}>
                        <Wire s={s} from={prev ? toneOf(prev.type) : before} to={toneOf(spec.type)} ends={[prev ? pathKey([...seqPath, i - 1]) : parent, key]} at={{ seqPath, index: i }} />
                        <Card s={s} spec={spec} path={path} off={off} depth={depth} />
                        {spec.note && (
                            <button type="button" className="afx-note" onClick={() => s.onEditNote(path)} data-off={off} data-testid="imcrm-flow-note">
                                <span>{spec.note.text}</span>
                                {spec.note.by && <small>{spec.note.by}</small>}
                            </button>
                        )}
                        <Branches s={s} spec={spec} path={path} off={off || spec.disabled === true} />
                    </Fragment>
                );
            })}
            {s.readOnly ? (
                steps.length === 0 && <p className="afx-ph-empty">{root ? __('Todavía no tiene pasos.') : __('Este camino no tiene pasos.')}</p>
            ) : (
                <>
                    <span className="afx-ph-w" data-end="true" style={{ '--from': `var(--w-${last ? toneOf(last.type) : before})`, '--to': 'var(--edge)' } as React.CSSProperties} aria-hidden />
                    {root && s.suggestion && (
                        <>
                            <SuggestionCard s={s} suggestion={s.suggestion} at={end} />
                            <span className="afx-ph-w" data-end="true" style={{ '--from': 'var(--edge)', '--to': 'var(--edge)' } as React.CSSProperties} aria-hidden />
                        </>
                    )}
                    <button
                        type="button"
                        className="afx-add"
                        aria-haspopup="dialog"
                        aria-expanded={s.menuAt === slotKey(end)}
                        onClick={() => s.onAdd(end)}
                        data-tour={root ? 'automation-add-action' : undefined}
                        data-testid="imcrm-flow-add"
                    >
                        <Plus size={17} aria-hidden />
                        {__('Agregar un paso')}
                    </button>
                </>
            )}
        </>
    );
}

/** ¿Se pasó por ese paso en la prueba o la corrida que se está viendo? */
const passed = (s: Scene, key: string): boolean => key === TRIGGER_KEY || (s.marks?.[key] !== undefined && s.marks[key].status !== 'idle');

/** La línea entre dos pasos, con su «+» (y, con la actividad a la vista, cuántas veces se pasó). */
function Wire({ s, from, to, ends, at }: { s: Scene; from: WireTone; to: WireTone; ends: [string, string]; at: Place }): JSX.Element {
    const lit = s.marks !== null && passed(s, ends[0]) && passed(s, ends[1]);
    const runs = s.counts ? (s.counts.steps[ends[1]]?.runs ?? 0) : null;
    const faded = (s.marks !== null && !lit) || runs === 0;
    const width = runs !== null ? 2.5 + 8 * (runs / s.max) : lit ? 5 : 3;
    return (
        <span
            className="afx-ph-w"
            data-lit={lit}
            data-faded={faded}
            data-short={s.readOnly && runs === null}
            style={{ '--from': `var(--w-${from})`, '--to': `var(--w-${to})`, '--thick': `${width}px` } as React.CSSProperties}
        >
            {!s.readOnly && (
                <button type="button" className="afx-plus" aria-haspopup="dialog" aria-expanded={s.menuAt === slotKey(at)} aria-label={__('Agregar un paso aquí')} onClick={() => s.onAdd(at)} data-testid="imcrm-flow-plus">
                    <Plus size={16} strokeWidth={2.4} aria-hidden />
                </button>
            )}
            {runs !== null && (
                <span className="afx-cnt" data-zero={runs === 0} title={sprintf(_n('Pasó %d vez', 'Pasó %d veces', runs), runs)}>
                    {runs}
                </span>
            )}
        </span>
    );
}

/** Lo que cuelga de un paso: los caminos entre los que decide, «Por cada uno» y «Si falla». */
function Branches({ s, spec, path, off }: { s: Scene; spec: ActionSpec; path: NodePath; off: boolean }): JSX.Element | null {
    const branches = branchesOf(spec, s.ctx.fields);
    if (branches.length === 0) return null;
    if (spec.type === 'if_else' || spec.type === 'switch') return <Paths s={s} spec={spec} path={path} branches={branches} off={off} />;
    const key = pathKey(path);
    return (
        <>
            {branches.map((b) => (
                <Fragment key={b.key}>
                    <Stub s={s} from={toneOf(spec.type)} to={b.tone} step={`${key}.${b.key}.0`} />
                    <div className="afx-ph-box" data-tone={b.tone} data-off={off} role="group" aria-label={b.label}>
                        <span className="afx-ph-tag" data-tone={b.tone}>
                            {b.label}
                            {s.counts && <b>{s.counts.branches[`${key}.${b.key}`] ?? 0}</b>}
                        </span>
                        <Sequence s={s} seqPath={[...path, b.key]} steps={b.steps} before={b.tone} off={off} />
                    </div>
                </Fragment>
            ))}
        </>
    );
}

/** La línea corta de un paso a lo que cuelga de él. */
function Stub({ s, from, to, step }: { s: Scene; from: WireTone; to: BranchTone; step: string }): JSX.Element {
    const lit = s.marks !== null && passed(s, step);
    return <span className="afx-ph-w" data-end="true" data-lit={lit} data-faded={s.marks !== null && !lit} style={{ '--from': `var(--w-${from})`, '--to': `var(--w-${to})`, '--thick': lit ? '5px' : '3px' } as React.CSSProperties} aria-hidden />;
}

/** Un camino a la vez, con el control para cambiar de uno a otro. */
function Paths({ s, spec, path, branches, off }: { s: Scene; spec: ActionSpec; path: NodePath; branches: FlowBranchInfo[]; off: boolean }): JSX.Element | null {
    const key = pathKey(path);
    const listRef = useRef<HTMLDivElement | null>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    const current = visibleBranch(branches, s.open[key]);
    const currentKey = current?.key;

    // Con muchos casos la fila se corre de lado: el elegido queda a la vista (sin mover la página).
    useLayoutEffect(() => {
        const list = listRef.current;
        const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!list || !tab) return;
        if (tab.offsetLeft < list.scrollLeft + 28 || tab.offsetLeft + tab.offsetWidth > list.scrollLeft + list.clientWidth - 28) {
            list.scrollLeft = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
        }
    }, [currentKey, branches.length]);
    // …y se difumina el lado donde hay más.
    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const measure = (): void => {
            const left = list.scrollLeft > 4;
            const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 4;
            setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
        };
        measure();
        list.addEventListener('scroll', measure, { passive: true });
        const ro = new ResizeObserver(measure);
        ro.observe(list);
        return () => {
            list.removeEventListener('scroll', measure);
            ro.disconnect();
        };
    }, [branches.length]);

    if (!current) return null;
    const id = (b: string): string => `${s.uid}-${key}.${b}`;
    const go = (index: number): void => {
        const next = branches[(index + branches.length) % branches.length]!;
        s.onOpen(key, next.key);
        listRef.current?.querySelector<HTMLElement>(`[data-branch="${next.key}"]`)?.focus({ preventScroll: true });
    };
    return (
        <>
            <Stub s={s} from={toneOf(spec.type)} to={current.tone} step={`${key}.${current.key}.0`} />
            <div className="afx-ph-box" data-tone={current.tone} data-off={off} data-tabs="true">
                <div ref={listRef} role="tablist" aria-label={sprintf(__('Caminos de «%s»'), stepPreview(spec, s.ctx).title)} className="afx-ph-tabs" data-left={edges.left} data-right={edges.right}>
                    {branches.map((b, i) => {
                        const on = b.key === current.key;
                        const missing = !on && Object.entries(s.issues).some(([k, list]) => list.length > 0 && k.startsWith(`${key}.${b.key}.`));
                        return (
                            <button
                                key={b.key}
                                type="button"
                                role="tab"
                                id={id(b.key)}
                                aria-selected={on}
                                aria-controls={id('panel')}
                                tabIndex={on ? 0 : -1}
                                className="afx-ph-tab"
                                data-tone={b.tone}
                                data-branch={b.key}
                                data-testid="imcrm-flow-branch"
                                onClick={() => s.onOpen(key, b.key)}
                                onKeyDown={(e) => {
                                    if (e.key === 'ArrowRight') go(i + 1);
                                    else if (e.key === 'ArrowLeft') go(i - 1);
                                    else if (e.key === 'Home') go(0);
                                    else if (e.key === 'End') go(branches.length - 1);
                                    else return;
                                    e.preventDefault();
                                }}
                            >
                                <span>{b.label}</span>
                                {s.counts && <b>{s.counts.branches[`${key}.${b.key}`] ?? 0}</b>}
                                {missing && (
                                    <i role="img" aria-label={__('Le falta algo')} title={__('Le falta algo a un paso de este camino')}>
                                        !
                                    </i>
                                )}
                            </button>
                        );
                    })}
                </div>
                <div role="tabpanel" id={id('panel')} aria-labelledby={id(current.key)}>
                    <Sequence key={current.key} s={s} seqPath={[...path, current.key]} steps={current.steps} before={current.tone} off={off} />
                </div>
            </div>
        </>
    );
}

/** La tarjeta de un paso (o del disparador): el mismo encabezado y los mismos datos del lienzo. */
function Card({ s, spec, path, off, depth }: { s: Scene; spec: ActionSpec | null; path: NodePath | null; off: boolean; depth: number }): JSX.Element {
    const key = path ? pathKey(path) : TRIGGER_KEY;
    const preview = spec ? stepPreview(spec, s.ctx) : triggerPreview(s.triggerType, s.triggerConfig, s.ctx);
    const issues = s.issues[key] ?? [];
    const mark = s.marks?.[key];
    const running = s.runningKey === key;
    const strip = s.marks !== null;
    const idle = strip && spec !== null && !running && (!mark || mark.status === 'idle');
    const conds = spec ? actionConditionCount(spec) : 0;
    const fail = spec && !branchesOf(spec, s.ctx.fields).some((b) => b.key === 'fail') ? onErrorBadge(spec) : null;
    const Icon = spec ? iconOf(spec) : triggerMetaFor(s.triggerType).icon;
    // El nombre del botón es lo que se ve, y además el número, el resultado y lo que falta (que van fuera o son un ícono).
    const more = [strip ? (running ? __('Pasando por aquí…') : (mark?.text ?? '')) : '', issues.length > 0 ? `${__('Le falta algo')}: ${issues.join(' ')}` : ''].filter(Boolean).join('. ');
    return (
        <div
            className="afx-nd"
            data-key={key}
            data-ini={spec === null}
            data-on={s.selected === key}
            data-bad={issues.length > 0 || mark?.status === 'bad'}
            data-off={off || spec?.disabled === true || idle}
            data-run={running}
            data-testid="imcrm-flow-step"
            data-type={spec?.type ?? 'trigger'}
        >
            <button type="button" className="afx-nd-h" aria-haspopup="dialog" onClick={() => s.onSelect(key)} data-tour={spec ? undefined : 'automation-trigger'}>
                <span className="imcrm-sr-only">{stepNumber(path)}. </span>
                {spec ? (
                    <StepTile tone={toneOf(spec.type)} icon={Icon} logo={connectorKeyOf(spec, s.catalog)} size={depth > 1 ? 34 : 40} />
                ) : (
                    <span className="afx-tile" style={{ background: 'rgba(255,255,255,.2)' }} aria-hidden>
                        <Icon size={20} />
                    </span>
                )}
                <span className="afx-tx">
                    <span className="afx-k">
                        <span className="afx-ph-kind">{preview.kind}</span>
                        {spec?.disabled && <span className="afx-chip">{__('Apagado')}</span>}
                        {conds > 0 && <span className="afx-chip" title={__('Sólo se hace si se cumple su condición')}>{__('Sólo si…')}</span>}
                        {fail && <span className="afx-chip" data-kind="fail" title={onErrorTitle(spec!)} data-testid="on-error-badge">{fail}</span>}
                    </span>
                    <span className="afx-t">{preview.title}</span>
                </span>
                {more !== '' && <span className="imcrm-sr-only">. {more}</span>}
                {issues.length > 0 ? (
                    <span className="afx-badge" data-status="bad" title={issues.join(' ')} data-testid="imcrm-step-issues" aria-hidden>!</span>
                ) : (
                    <ChevronRight size={17} aria-hidden className="afx-ph-go" />
                )}
            </button>
            <PreviewBody preview={preview} />
            {strip && (
                <div className="afx-strip" data-status={running ? 'run' : (mark?.status ?? 'idle')} data-testid="imcrm-flow-mark">
                    {running ? <span className="afx-spin afx-ph-ring" aria-hidden /> : <StatusGlyph status={mark?.status ?? 'idle'} />}
                    <span>{running ? __('Pasando por aquí…') : (mark?.text ?? (spec ? __('No pasó por aquí') : __('Empieza aquí')))}</span>
                </div>
            )}
        </div>
    );
}

function SuggestionCard({ s, suggestion, at }: { s: Scene; suggestion: Suggestion; at: Place }): JSX.Element {
    return (
        <div className="afx-hint afx-in" data-testid="imcrm-flow-suggestion">
            <span className="afx-hint-k">
                <Sparkles size={14} aria-hidden />
                {__('Sugerencia')}
            </span>
            <p className="afx-hint-t">{suggestion.text}</p>
            <span className="afx-hint-b">
                <button type="button" onClick={() => s.onInsert(at.seqPath, at.index, suggestion.steps)}>{__('Agregar')}</button>
                <button type="button" onClick={s.onDismissSuggestion}>{__('No, gracias')}</button>
            </span>
        </div>
    );
}
