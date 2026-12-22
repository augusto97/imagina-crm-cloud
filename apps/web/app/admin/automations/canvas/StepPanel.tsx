import { forwardRef, useEffect, useId, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Copy, Loader2, MoreHorizontal, Power, StickyNote, Trash2, X } from 'lucide-react';
import { ACTION_NOTE_MAX, ON_ERROR_EXEMPT_ACTIONS, readOnError, type AutomationTestRunInput } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAutomationTestRun } from '@/hooks/useAutomations';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useEventCallback } from '@/hooks/useEventCallback';
import { getBootData } from '@/lib/boot';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ActionMeta, ActionSpec, TriggerConfig, TriggerMeta } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { branchOf, excludedActionsAt, getNode, pathKey, type BranchKey, type NodePath } from '../actionsTree';
import { ActionTypeSelect, isTypeGone } from '../ActionTypeSelect';
import { StepDetails } from '../AutomationTestPanel';
import { actionConditionCount, triggerMetaFor } from '../automationMeta';
import { ConditionEditor, type ConditionRule } from '../ConditionEditor';
import { ActionConfigEditor, NO_CONDITION_ACTIONS, TriggerConfigEditor, helpForTrigger, useConditionFields } from '../config-editors';
import { LoopItemProvider, StepScope } from '../flowContext';
import { TagText } from '../TagText';
import { TriggerOptions } from '../TriggerOptions';
import { connectorKeyOf, iconOf, StepTile } from './pieces';
import { stepPreview, toneOf, triggerPreview, type PreviewContext, type Tone } from './stepPreview';
import { usePref } from './usePref';
import './canvas.css';

/**
 * v0.1.522 — El panel derecho del editor: los ajustes de UN paso (o del
 * inicio), sin ventana encima del flujo. «Ajustes», «Sólo si…» y «Si falla»
 * van en pestañas —antes eran plegables al pie que nadie abría— y debajo de los
 * ajustes se ve cómo queda con un registro real.
 *
 * v0.1.524 — el tipo de paso se cambia desde el encabezado y las acciones van
 * en un solo menú: lo primero que se lee es el título y, abajo, sus ajustes.
 */

// ─────────────────────────── El marco, común a los cuatro paneles ───────────────────────────

/** Encabezado fijo y un solo scroll. Lo usan también «Probar» e «Historial». */
export function PanelFrame({
    label,
    testId,
    header,
    children,
}: {
    label: string;
    testId: string;
    header: React.ReactNode;
    children: React.ReactNode;
}): JSX.Element {
    return (
        <section
            aria-label={label}
            data-testid={testId}
            className="imcrm-flex imcrm-h-full imcrm-min-h-0 imcrm-w-full imcrm-min-w-0 imcrm-flex-col imcrm-bg-card imcrm-text-foreground"
        >
            <header className="imcrm-shrink-0 imcrm-border-b imcrm-border-border">{header}</header>
            <div className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-overflow-x-hidden imcrm-overscroll-contain">{children}</div>
        </section>
    );
}

/** Un botón de ícono del encabezado; en el celular, del tamaño de un dedo. */
export const PanelButton = forwardRef<HTMLButtonElement, { label: string; phone?: boolean } & Omit<React.ComponentPropsWithoutRef<typeof Button>, 'aria-label'>>(function PanelButton(
    { label, phone, className, children, ...rest },
    ref,
) {
    return (
        <Button
            ref={ref}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            title={label}
            className={cn('imcrm-shrink-0 imcrm-text-muted-foreground hover:imcrm-text-foreground', phone ? 'imcrm-h-11 imcrm-w-11' : 'imcrm-h-8 imcrm-w-8', className)}
            {...rest}
        >
            {children}
        </Button>
    );
});

/** «Volver» a la izquierda en el celular (el panel es la pantalla); «Cerrar» a la derecha en el escritorio. */
export function PanelHead({
    kicker,
    title,
    tile,
    actions,
    onClose,
    phone = false,
}: {
    /** Qué es, en chico: un texto, o el selector del tipo de paso. */
    kicker?: React.ReactNode;
    title: string;
    tile?: React.ReactNode;
    actions?: React.ReactNode;
    onClose: () => void;
    phone?: boolean;
}): JSX.Element {
    return (
        <div className={cn('imcrm-flex imcrm-items-center imcrm-gap-2.5', phone ? 'imcrm-py-2 imcrm-pl-1 imcrm-pr-1.5' : 'imcrm-py-3 imcrm-pl-4 imcrm-pr-2.5')}>
            {phone && (
                <PanelButton label={__('Volver al flujo')} phone onClick={onClose} data-testid="imcrm-panel-back">
                    <ArrowLeft className="imcrm-h-5 imcrm-w-5" />
                </PanelButton>
            )}
            {tile && (
                // El color del ícono sale de las variables del lienzo, que sólo existen dentro de `.afx`.
                <span className="afx imcrm-inline-flex imcrm-shrink-0">{tile}</span>
            )}
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                {typeof kicker === 'string' ? <span className="imcrm-truncate imcrm-text-xs imcrm-leading-5 imcrm-text-muted-foreground">{kicker}</span> : kicker}
                <h2 className="imcrm-line-clamp-2 imcrm-text-[15px] imcrm-font-semibold imcrm-leading-snug" title={title}>
                    {title}
                </h2>
            </div>
            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center">
                {actions}
                {!phone && (
                    <PanelButton label={__('Cerrar el panel')} onClick={onClose} data-testid="imcrm-panel-close">
                        <X className="imcrm-h-4 imcrm-w-4" />
                    </PanelButton>
                )}
            </div>
        </div>
    );
}

/** Lo que falta para poder encenderla, en ámbar. */
function IssuesBox({ issues, id }: { issues: string[]; id?: string }): JSX.Element | null {
    if (issues.length === 0) return null;
    return (
        <div
            id={id}
            className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-warning/40 imcrm-bg-warning/10 imcrm-px-3 imcrm-py-2.5 imcrm-text-[13px] imcrm-leading-snug imcrm-text-[hsl(var(--imcrm-warning-ink))]"
            data-testid="imcrm-step-issues-panel"
        >
            <AlertTriangle className="imcrm-mt-px imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
            {issues.length === 1 ? (
                <p className="imcrm-min-w-0 imcrm-break-words">{issues[0]}</p>
            ) : (
                <ul className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-1">
                    {issues.map((m) => (
                        <li key={m} className="imcrm-break-words">
                            {m}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

// ─────────────────────────── El paso ───────────────────────────

export type StepTab = 'settings' | 'condition' | 'error';

export interface StepPanelProps {
    path: NodePath;
    actions: ActionSpec[];
    listId: number;
    automationId?: number;
    triggerType: string;
    triggerConfig: TriggerConfig;
    catalog: ActionMeta[];
    /** `ctx.fields` son los campos de la lista. */
    ctx: PreviewContext;
    /** Lo que le falta a ESTE paso, ya en palabras. */
    issues: string[];
    tab: StepTab;
    onTabChange: (t: StepTab) => void;
    onChange: (next: ActionSpec) => void;
    onDuplicate: () => void;
    onRemove: () => void;
    onToggleDisabled: () => void;
    onMove: (dir: 1 | -1) => void;
    onClose: () => void;
    /** Cada vez que cambia (y es > 0) abre y enfoca la nota. */
    noteFocus: number;
    /** Pantalla completa en el celular: botón «volver» en vez de cerrar. */
    phone?: boolean;
}

/** Las pestañas que tienen sentido en este paso. */
function tabsOf(spec: ActionSpec): StepTab[] {
    const out: StepTab[] = ['settings'];
    if (!NO_CONDITION_ACTIONS.includes(spec.type)) out.push('condition');
    if (!ON_ERROR_EXEMPT_ACTIONS.includes(spec.type)) out.push('error');
    return out;
}

/**
 * El último pedido de «Poner una nota» ya atendido, por pantalla (la función que
 * cambia de pestaña es la misma mientras la pantalla vive). La pantalla vuelve a
 * montar el panel al elegir otro paso o al deshacer, y el contador sigue donde
 * quedó: sin esto, cada paso que se tocara después abría y enfocaba su nota.
 */
const noteServed = new WeakMap<StepPanelProps['onTabChange'], number>();

export function StepPanel(p: StepPanelProps): JSX.Element {
    const spec = getNode(p.actions, p.path);
    const { noteFocus, onTabChange } = p;
    const [askNote, setAskNote] = useState(false);
    const page = useRef(onTabChange);
    page.current = onTabChange;
    useEffect(() => {
        if (noteFocus <= 0 || noteServed.get(page.current) === noteFocus) return;
        noteServed.set(page.current, noteFocus);
        setAskNote(true);
        page.current('settings');
    }, [noteFocus]);
    if (!spec) return <></>;
    // Al elegir otro paso los editores arrancan de cero (guardan sus filas a medio escribir).
    return <StepPanelBody key={pathKey(p.path)} {...p} spec={spec} askNote={askNote} onNoteAsked={() => setAskNote(false)} />;
}

function StepPanelBody({ spec, askNote, onNoteAsked, ...p }: StepPanelProps & { spec: ActionSpec; askNote: boolean; onNoteAsked: () => void }): JSX.Element {
    const { path, actions, phone = false } = p;
    const preview = stepPreview(spec, p.ctx);
    const seqPath = path.slice(0, -1);
    const index = Number(path[path.length - 1]);
    const siblings = seqPath.length === 0 ? actions : branchOf(getNode(actions, path.slice(0, -2)) ?? spec, path[path.length - 2] as BranchKey);
    const tabs = tabsOf(spec);
    // Un paso al que cambiaron de tipo puede haberse quedado sin la pestaña elegida.
    const tab = tabs.includes(p.tab) ? p.tab : 'settings';
    const dots: Record<StepTab, boolean> = { settings: false, condition: actionConditionCount(spec) > 0, error: readOnError(spec.on_error).mode !== 'stop' };
    const ids = useId();
    const off = spec.disabled === true;
    // Lo que cuelga de una condición o una repetición no se puede pasar a otro tipo.
    const exclude = [...new Set([...CONTAINERS, ...excludedActionsAt(seqPath)])];
    const fixedType = CONTAINERS.includes(spec.type);
    const gone = !fixedType && isTypeGone(spec, p.catalog, exclude);
    const panel = (t: StepTab, children: React.ReactNode): JSX.Element => (
        // Las tres quedan montadas: una fila a medio escribir no se pierde al mirar otra pestaña.
        <div
            key={t}
            {...(tabs.length > 1 ? { role: 'tabpanel', id: `${ids}-p-${t}`, 'aria-labelledby': `${ids}-t-${t}` } : {})}
            hidden={t !== tab}
            data-testid={`imcrm-step-pane-${t}`}
        >
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-px-3.5 imcrm-py-4">{children}</div>
        </div>
    );

    return (
        <PanelFrame
            label={sprintf(__('Ajustes del paso: %s'), preview.title)}
            testId="imcrm-step-panel"
            header={
                <>
                    <PanelHead
                        phone={phone}
                        kicker={fixedType || gone ? preview.kind : <ActionTypeSelect kicker={preview.kind} spec={spec} actionsCatalog={p.catalog} onChange={p.onChange} exclude={exclude} />}
                        title={preview.title}
                        tile={<StepTile tone={toneOf(spec.type)} icon={iconOf(spec)} logo={connectorKeyOf(spec, p.catalog)} size={34} />}
                        onClose={p.onClose}
                        actions={
                            <>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <PanelButton label={__('Más acciones del paso')} phone={phone} data-testid="imcrm-step-more">
                                            <MoreHorizontal className="imcrm-h-4 imcrm-w-4" />
                                        </PanelButton>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem onSelect={p.onDuplicate} data-testid="imcrm-step-duplicate">
                                            <Copy className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Duplicar')}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={index === 0} onSelect={() => p.onMove(-1)}>
                                            <ArrowUp className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Subir')}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={index >= siblings.length - 1} onSelect={() => p.onMove(1)}>
                                            <ArrowDown className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Bajar')}
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onSelect={p.onToggleDisabled}>
                                            <Power className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {off ? __('Encender este paso') : __('Apagar este paso')}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onSelect={p.onRemove} className="imcrm-text-destructive focus:imcrm-text-destructive" data-testid="imcrm-step-remove">
                                            <Trash2 className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Quitar')}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </>
                        }
                    />
                    {off && (
                        <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-border-t imcrm-border-border imcrm-bg-muted/60 imcrm-px-4 imcrm-py-2 imcrm-text-[13px]" data-testid="imcrm-step-off">
                            <span className="imcrm-font-medium">{__('Este paso está apagado')}</span>
                            <Button type="button" size="sm" variant="outline" className={cn('imcrm-shrink-0', phone ? 'imcrm-h-10' : 'imcrm-h-7')} onClick={p.onToggleDisabled}>
                                {__('Encender')}
                            </Button>
                        </div>
                    )}
                    {tabs.length > 1 && <Tabs ids={ids} tabs={tabs} tab={tab} dots={dots} onChange={p.onTabChange} phone={phone} />}
                </>
            }
        >
            <LoopScope actions={actions} path={path} listId={p.listId}>
                <StepScope path={path}>
                    {panel(
                        'settings',
                        <>
                            <IssuesBox issues={p.issues} />
                            {gone && <ActionTypeSelect spec={spec} actionsCatalog={p.catalog} onChange={p.onChange} exclude={exclude} />}
                            <StepSettings spec={spec} onChange={p.onChange} fields={p.ctx.fields} />
                            <NoteEditor note={spec.note} onChange={(note) => p.onChange(withNote(spec, note))} ask={askNote} onAsked={onNoteAsked} visible={tab === 'settings'} />
                            {PREVIEWED.has(spec.type) && !off && p.issues.length === 0 && (
                                <StepExample
                                    path={path}
                                    actions={actions}
                                    listId={p.listId}
                                    automationId={p.automationId}
                                    triggerType={p.triggerType}
                                    triggerConfig={p.triggerConfig}
                                    fields={p.ctx.fields}
                                />
                            )}
                        </>,
                    )}
                    {tabs.includes('condition') && panel('condition', <ActionConfigEditor section="condition" spec={spec} onChange={p.onChange} fields={p.ctx.fields} />)}
                    {tabs.includes('error') && panel('error', <ActionConfigEditor section="error" spec={spec} onChange={p.onChange} fields={p.ctx.fields} />)}
                </StepScope>
            </LoopScope>
        </PanelFrame>
    );
}

const TABS: Record<StepTab, { label: string; dataTour?: string }> = {
    settings: { label: 'Ajustes' },
    condition: { label: 'Sólo si…' },
    error: { label: 'Si falla', dataTour: 'automation-on-error' },
};

function Tabs({
    ids,
    tabs,
    tab,
    dots,
    onChange,
    phone,
}: {
    ids: string;
    tabs: StepTab[];
    tab: StepTab;
    dots: Record<StepTab, boolean>;
    onChange: (t: StepTab) => void;
    phone: boolean;
}): JSX.Element {
    const refs = useRef<Partial<Record<StepTab, HTMLButtonElement | null>>>({});
    const go = (e: React.KeyboardEvent): void => {
        const i = tabs.indexOf(tab);
        const to =
            e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length]
            : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length]
            : e.key === 'Home' ? tabs[0]
            : e.key === 'End' ? tabs[tabs.length - 1]
            : undefined;
        if (!to) return;
        e.preventDefault();
        // El lienzo también escucha las flechas (se mueve de paso en paso).
        e.stopPropagation();
        onChange(to);
        refs.current[to]?.focus();
    };
    return (
        <div role="tablist" aria-label={__('Ajustes del paso')} className="imcrm-flex imcrm-gap-1 imcrm-px-3" onKeyDown={go}>
            {tabs.map((t) => {
                const active = t === tab;
                return (
                    <button
                        key={t}
                        ref={(el) => {
                            refs.current[t] = el;
                        }}
                        type="button"
                        role="tab"
                        id={`${ids}-t-${t}`}
                        aria-controls={`${ids}-p-${t}`}
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => onChange(t)}
                        className={cn(
                            'imcrm-relative imcrm-inline-flex imcrm-items-center imcrm-gap-1.5 imcrm-rounded-t-md imcrm-px-2.5 imcrm-text-[13px] imcrm-font-medium imcrm-transition-colors',
                            'focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-inset focus-visible:imcrm-ring-ring',
                            'after:imcrm-absolute after:imcrm-inset-x-2.5 after:imcrm-bottom-0 after:imcrm-h-0.5 after:imcrm-rounded-full after:imcrm-content-[""]',
                            phone ? 'imcrm-h-11' : 'imcrm-h-9',
                            active ? 'imcrm-text-[color:var(--imcrm-primary-ink-color)] after:imcrm-bg-primary' : 'imcrm-text-muted-foreground hover:imcrm-text-foreground',
                        )}
                        data-testid={`imcrm-step-tab-${t}`}
                        data-tour={TABS[t].dataTour}
                    >
                        {__(TABS[t].label)}
                        {dots[t] && (
                            <span className="imcrm-h-1.5 imcrm-w-1.5 imcrm-rounded-full imcrm-bg-primary" data-testid="imcrm-step-tab-dot">
                                <span className="imcrm-sr-only">{__('(configurado)')}</span>
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

/** v0.1.288 — Un paso DENTRO de una repetición edita con el vinculado de esa vuelta a mano. */
function LoopScope({ actions, path, listId, children }: { actions: ActionSpec[]; path: NodePath; listId: number; children: React.ReactNode }): JSX.Element {
    const at = path.lastIndexOf('each');
    if (at < 0) return <>{children}</>;
    const loop = getNode(actions, path.slice(0, at));
    return (
        <LoopItemProvider listId={listId} relationFieldId={Number(loop?.config.relation_field_id) || 0}>
            {children}
        </LoopItemProvider>
    );
}

const CONTAINERS = ['if_else', 'switch', 'for_each_linked'];

/** Los ajustes propios del tipo de paso; lo que cuelga de él se arma en el lienzo. */
function StepSettings({
    spec,
    onChange,
    fields,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const condFields = useConditionFields(fields);
    if (spec.type === 'if_else') {
        return (
            <ConditionEditor
                value={spec.config.condition as ConditionRule[] | Record<string, unknown> | undefined}
                onChange={(next) => onChange({ ...spec, config: { ...spec.config, condition: next } })}
                fields={condFields}
                helperText={__('Si el registro cumple TODAS las condiciones sigue por «Sí»; si no, por «No». Los pasos de cada camino se arman en el flujo.')}
            />
        );
    }
    const editor = <ActionConfigEditor section="settings" spec={spec} onChange={onChange} fields={fields} />;
    if (spec.type === 'for_each_linked') {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                <p className="imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground">
                    {__('Elige la relación y, si quieres, un filtro. Los pasos que se repiten se arman dentro del marco, en el flujo.')}
                </p>
                {editor}
            </div>
        );
    }
    return editor;
}

// ─────────────────────────── La nota para el equipo ───────────────────────────

/** Vacía = sin la clave `note` (no una nota en blanco pegada al paso). */
function withNote(spec: ActionSpec, text: string): ActionSpec {
    if (text.trim() === '') {
        const { note: _gone, ...rest } = spec;
        return rest;
    }
    const by = getBootData().user.displayName.trim().slice(0, 120);
    return { ...spec, note: by !== '' ? { text, by } : { text } };
}

function NoteEditor({
    note,
    onChange,
    ask,
    onAsked,
    visible,
}: {
    note: ActionSpec['note'];
    onChange: (text: string) => void;
    /** Se pidió escribirla desde el flujo: abrirla y dejar el cursor ahí. */
    ask: boolean;
    onAsked: () => void;
    visible: boolean;
}): JSX.Element {
    const saved = note?.text ?? '';
    // Lo escrito vive aquí: con espacios al principio o al borrar todo, la clave se quita y el campo no salta.
    const [text, setText] = useState(saved);
    const [open, setOpen] = useState(saved !== '');
    const [pending, setPending] = useState(false);
    const ref = useRef<HTMLTextAreaElement | null>(null);
    const id = useId();
    const asked = useEventCallback(onAsked);
    useEffect(() => {
        if (!ask) return;
        setOpen(true);
        setPending(true);
        asked();
    }, [ask, asked]);
    // En dos tiempos: primero hay que estar en «Ajustes» y con el campo dibujado.
    useEffect(() => {
        if (!pending || !open || !visible || !ref.current) return;
        setPending(false);
        ref.current.focus({ preventScroll: true });
        ref.current.scrollIntoView({ block: 'center' });
    }, [pending, open, visible]);

    if (!open) {
        return (
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="imcrm-w-fit imcrm-gap-1.5 imcrm-px-2 imcrm-text-muted-foreground"
                onClick={() => {
                    setOpen(true);
                    setPending(true);
                }}
                data-testid="imcrm-step-note-add"
            >
                <StickyNote className="imcrm-h-4 imcrm-w-4" />
                {__('Agregar una nota para el equipo')}
            </Button>
        );
    }
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border imcrm-pt-4">
            <label htmlFor={id} className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-[13px] imcrm-font-medium">
                <StickyNote className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" aria-hidden />
                {__('Nota para el equipo')}
            </label>
            <Textarea
                id={id}
                ref={ref}
                value={text}
                maxLength={ACTION_NOTE_MAX}
                rows={3}
                placeholder={__('Por ejemplo: falta el texto final del correo.')}
                aria-describedby={`${id}-hint`}
                className="focus-visible:imcrm-ring-offset-0"
                onChange={(e) => {
                    setText(e.target.value);
                    onChange(e.target.value);
                }}
                onBlur={() => {
                    if (text.trim() === '') setText('');
                }}
                data-testid="imcrm-step-note"
            />
            <p id={`${id}-hint`} className="imcrm-flex imcrm-justify-between imcrm-gap-3 imcrm-text-xs imcrm-text-muted-foreground">
                <span className="imcrm-min-w-0 imcrm-break-words">{note?.by ? sprintf(__('La escribió %s. Sólo la ve tu equipo.'), note.by) : __('Sólo la ve tu equipo, pegada al paso.')}</span>
                {text.length > ACTION_NOTE_MAX - 100 && <span className="imcrm-shrink-0 imcrm-tabular-nums">{`${text.length}/${ACTION_NOTE_MAX}`}</span>}
            </p>
        </div>
    );
}

// ─────────────────────────── «Así queda con «Acme»» ───────────────────────────

/** Los pasos en los que ver el resultado armado ayuda a escribirlos. */
const PREVIEWED: ReadonlySet<string> = new Set(['send_email', 'notify_in_app', 'update_field', 'create_record', 'add_comment', 'call_webhook', 'connector_action']);

/**
 * Corre la prueba simulada (nada sale ni se escribe) con el último registro y
 * muestra SÓLO este paso. Espera a que se deje de escribir y se puede plegar:
 * plegada no pide nada.
 */
function StepExample({
    path,
    actions,
    listId,
    automationId,
    triggerType,
    triggerConfig,
    fields,
}: {
    path: NodePath;
    actions: ActionSpec[];
    listId: number;
    automationId?: number;
    triggerType: string;
    triggerConfig: TriggerConfig;
    fields: FieldEntity[];
}): JSX.Element | null {
    // Un correo ya muestra arriba su diseño: con datos reales, a pedido.
    const mail = getNode(actions, path)?.type === 'send_email';
    const [pref, setPref] = usePref<'open' | 'closed'>(mail ? 'imcrm-auto-email-preview' : 'imcrm-auto-step-preview', mail ? 'closed' : 'open', ['open', 'closed']);
    const open = pref === 'open';
    const key = pathKey(path);
    const root = Number(path[0]);
    // Lo que viene después no cambia cómo queda éste.
    const signature = useMemo(
        () => JSON.stringify({ trigger_type: triggerType, trigger_config: triggerConfig, actions: actions.slice(0, root + 1) }),
        [triggerType, triggerConfig, actions, root],
    );
    const settled = useDebouncedValue(signature, 900);
    const test = useAutomationTestRun(listId);
    const { data, isFetching, isError } = useQuery({
        queryKey: ['automation-step-preview', String(listId), automationId ?? 0, key, settled] as const,
        queryFn: async () => {
            const out = await test.mutateAsync({
                ...(JSON.parse(settled) as Pick<AutomationTestRunInput, 'trigger_type' | 'trigger_config' | 'actions'>),
                ...(automationId ? { automation_id: automationId } : {}),
                real_steps: [],
            });
            return { record: out.record, step: out.steps.find((s) => s.path === key) ?? null };
        },
        enabled: open,
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
        placeholderData: keepPreviousData,
    });
    const id = useId();
    // Una lista sin registros no tiene con qué: no se muestra nada.
    if (open && data && !data.record) return null;

    const updating = open && (isFetching || settled !== signature);
    const name = data?.record?.title ?? '';
    const step = data?.step ?? null;
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-canvas" data-testid="imcrm-step-example">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setPref(open ? 'closed' : 'open')}
                className="imcrm-flex imcrm-min-h-10 imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-xl imcrm-px-3 imcrm-py-2 imcrm-text-left imcrm-text-[13px] imcrm-font-medium focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                data-testid="imcrm-step-example-toggle"
            >
                <ChevronRight className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-transition-transform', open && 'imcrm-rotate-90')} aria-hidden />
                <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate">{open && name !== '' ? sprintf(__('Así queda con «%s»'), name) : __('Así queda con un registro real')}</span>
                {updating && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0 imcrm-animate-spin imcrm-text-muted-foreground" aria-hidden />}
            </button>
            <div id={id} hidden={!open}>
                <div className={cn('imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-px-3 imcrm-pb-3 imcrm-transition-opacity', updating && data && 'imcrm-opacity-60')}>
                    {isError && !isFetching ? (
                        <Line>{__('No se pudo armar la vista previa.')}</Line>
                    ) : !data ? (
                        <Line>{__('Armando la vista previa…')}</Line>
                    ) : !step ? (
                        <Line>{sprintf(__('Con «%s» no se llega a este paso.'), name)}</Line>
                    ) : step.status === 'skipped' || step.status === 'failed' ? (
                        <Line>{step.message}</Line>
                    ) : (
                        <StepDetails step={step} fields={fields} checks={false} />
                    )}
                </div>
            </div>
        </div>
    );
}

function Line({ children }: { children: React.ReactNode }): JSX.Element {
    return <p className="imcrm-break-words imcrm-text-xs imcrm-text-muted-foreground">{children}</p>;
}

// ─────────────────────────── El inicio (el disparador) ───────────────────────────

export interface TriggerPanelProps {
    triggerType: string;
    triggerConfig: TriggerConfig;
    triggers: TriggerMeta[];
    fields: FieldEntity[];
    issues: string[];
    onTypeChange: (type: string) => void;
    onConfigChange: (c: TriggerConfig) => void;
    onClose: () => void;
    phone?: boolean;
}

const TRIGGER_TONE: Tone = 'teal';

export function TriggerPanel(p: TriggerPanelProps): JSX.Element {
    const preview = triggerPreview(p.triggerType, p.triggerConfig, { fields: p.fields, lists: [], triggerType: p.triggerType });
    const help = helpForTrigger(p.triggerType);
    const id = useId();
    return (
        <PanelFrame
            label={__('Cuándo empieza')}
            testId="imcrm-trigger-panel"
            header={
                <PanelHead
                    phone={p.phone}
                    kicker={preview.kind}
                    title={preview.title}
                    tile={<StepTile tone={TRIGGER_TONE} icon={triggerMetaFor(p.triggerType).icon} size={34} />}
                    onClose={p.onClose}
                />
            }
        >
            <div className="imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-p-4">
                <IssuesBox issues={p.issues} />
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <label htmlFor={id} className="imcrm-text-[13px] imcrm-font-medium">
                        {__('Disparador')}
                    </label>
                    <Select id={id} value={p.triggerType} onChange={(e) => p.onTypeChange(e.target.value)} aria-label={__('Disparador')}>
                        <TriggerOptions triggers={p.triggers} />
                    </Select>
                </div>
                {help !== '' && (
                    <p className="imcrm-rounded-lg imcrm-border imcrm-border-info/20 imcrm-bg-info/5 imcrm-p-3 imcrm-text-xs imcrm-leading-relaxed imcrm-text-foreground"><TagText>{help}</TagText></p>
                )}
                <TriggerConfigEditor triggerType={p.triggerType} config={p.triggerConfig} onChange={p.onConfigChange} fields={p.fields} />
            </div>
        </PanelFrame>
    );
}
