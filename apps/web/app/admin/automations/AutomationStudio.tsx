import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
    AlertCircle,
    CircleHelp,
    CopyPlus,
    FileText,
    FlaskConical,
    GitCommitVertical,
    History as HistoryIcon,
    Loader2,
    PanelLeftOpen,
    PanelRightOpen,
    PencilRuler,
    Play,
    Plus,
    Redo2,
    Sparkles,
    Undo2,
    X,
    Zap,
} from 'lucide-react';
import {
    automationConfigIssues,
    automationStepsIssue,
    companyCalendar,
    countAutomationSteps,
    flowShape,
    type AutomationAiDraftResult,
    type AutomationTestRunResult,
    type AutomationVersion,
} from '@imagina-base/shared';

import { BuilderMobileTopBar, BuilderModeSwitch, BuilderTopBar, InlineName, MoreMenu, type BuilderMode, type MenuAction } from '@/admin/builder/BuilderShell';
import { help, useHelpAvailability } from '@/admin/help/helpBus';
import { PresenceAvatars } from '@/admin/presence/PresenceAvatars';
import { namesText } from '@/admin/presence/presenceText';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useAutomationAiDraftStatus } from '@/hooks/useAutomationAiDraft';
import { automationsKeys, useAutomationActivity, useCreateAutomation, useDuplicateAutomation, useUpdateAutomation } from '@/hooks/useAutomations';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useCompanyHours } from '@/hooks/useCompanyHours';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useRelationPaths } from '@/hooks/useRelationPaths';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { api, ApiError } from '@/lib/api';
import { versionOf } from '@/lib/mergeEdits';
import { EDITING_CONTENT, usePresence } from '@/lib/presence/usePresence';
import { __, _n, sprintf } from '@/lib/i18n';
import { lazyDialog } from '@/lib/lazyDialog';
import { formatDateTime, getTenantTimeZone } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';
import { parseUtcDate } from '@/lib/utcDate';
import type { ActionMeta, ActionSpec, AutomationEntity, AutomationRunEntity, CreateAutomationInput, TriggerMeta } from '@/types/automation';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';

import { canPlaceAt, duplicateAt, excludedActionsAt, followStep, getNode, insertAt, moveStep, parsePath, pathKey, removeAt, updateNode, type NodePath, type SeqPath } from './actionsTree';
import { draftToFormState, formStateAsVersion, formStateToCurrent, hasAutomationContent } from './aiDraft';
import { AutomationAiDraftNote } from './AutomationAiDraftNote';
import { describeVersionChanges } from './automationMeta';
import { AutomationVersionsSheet, versionHasSecrets } from './AutomationVersionsSheet';
import { AutomationEditorAutomationContext, AutomationEditorListContext, cleanTriggerConfig, EMPTY_AUTOMATION_STATE, fromAutomation, withScheduleZone, type AutomationFormState } from './config-editors';
import { ActivityPill, FlowCanvas } from './canvas/FlowCanvas';
import { canRedo, canUndo, mapHistory, pushHistory, redo, startHistory, undo, type History } from './canvas/history';
import { describeIssue, issuesByStep, issueStepKey } from './canvas/issues';
import { FLOW_VIEWS, TRIGGER_KEY, type FlowView } from './canvas/layout';
import { marksFromRun, marksFromTest } from './canvas/marks';
import { PhoneFlow } from './canvas/PhoneFlow';
import { RunsPane } from './canvas/RunsPane';
import { StepLibrary } from './canvas/StepLibrary';
import { StepPanel, TriggerPanel, type StepTab } from './canvas/StepPanel';
import type { PreviewContext } from './canvas/stepPreview';
import { suggestNext } from './canvas/suggest';
import { SummaryPanel } from './canvas/SummaryPanel';
import { TestBar } from './canvas/TestBar';
import { TestPane } from './canvas/TestPane';
import { usePlayback } from './canvas/usePlayback';
import { usePref } from './canvas/usePref';
import { useStepDrag } from './canvas/useStepDrag';
import { AutomationFlowContext, type AutomationFlowValue } from './flowContext';

// v0.1.463 — «Describir con IA»: el diálogo se baja la primera vez que se abre.
const AutomationAiDraftDialog = lazyDialog(() => import('./AutomationAiDraftDialog').then((m) => ({ default: m.AutomationAiDraftDialog })));

type StudioMode = 'design' | 'test' | 'history';

const ON_OFF = ['on', 'off'] as const;

/**
 * v0.1.522 (ADR-S126) — El editor de una automatización, a pantalla completa:
 * la biblioteca de pasos a la izquierda, el flujo al centro (en tres vistas) y,
 * a la derecha, lo del paso elegido, la prueba o el historial. Reemplaza a los
 * modos «Flujo» y «Lienzo». En el celular, una columna con las mismas tarjetas.
 */
export function AutomationStudio({
    list,
    editing,
    triggers,
    catalog,
    fields,
    lists,
    preset,
}: {
    list: ListSummary;
    editing: AutomationEntity | null;
    triggers: TriggerMeta[];
    catalog: ActionMeta[];
    fields: FieldEntity[];
    lists: ListSummary[];
    /** Estado inicial (una receta, o «Automatizar» desde una columna). */
    preset: AutomationFormState | null;
}): JSX.Element {
    const navigate = useNavigate();
    const toast = useToast();
    const qc = useQueryClient();
    const create = useCreateAutomation(list.id);
    const update = useUpdateAutomation(list.id);
    const duplicate = useDuplicateAutomation(list.id);
    const relationPaths = useRelationPaths(list.id);
    const hours = useCompanyHours();
    const { help: hasHelp } = useHelpAvailability();
    const backTo = `/lists/${list.slug}/automations`;

    // ── Lo que se edita, con deshacer ───────────────────────────────
    const [hist, setHist] = useState<History<AutomationFormState>>(() => startHistory(editing ? fromAutomation(editing) : (preset ?? EMPTY_AUTOMATION_STATE)));
    const state = hist.present;
    const stateRef = useRef(state);
    stateRef.current = state;
    // Los editores de cada paso guardan estado propio: al deshacer se montan de nuevo.
    const [rev, setRev] = useState(0);
    const edit = useCallback((next: (s: AutomationFormState) => AutomationFormState, key: string | null = null): void => {
        // Un aviso de al guardar habla de lo que había: al cambiar algo, ya no vale.
        setError(null);
        const now = Date.now();
        setHist((h) => {
            const s = next(h.present);
            return s === h.present ? h : pushHistory(h, s, key, now);
        });
    }, []);

    const confirm = useConfirm();
    // v0.1.525 — la versión del servidor sobre la que se está trabajando.
    const versionRef = useRef(editing?.updated_at);
    const [savedJson, setSavedJson] = useState(() => JSON.stringify(editing ? fromAutomation(editing) : EMPTY_AUTOMATION_STATE));
    const dirty = useMemo(() => JSON.stringify(state) !== savedJson, [state, savedJson]);
    const { confirmLeave } = useUnsavedChangesGuard(dirty, __('Tienes cambios sin guardar en esta automatización. Si sales ahora, se pierden.'));
    // ADR-S128 — quién más tiene abierta esta automatización, y si tiene cambios.
    const others = usePresence(editing ? { type: 'automation', list_id: list.id, automation_id: editing.id } : null, dirty ? EDITING_CONTENT : undefined);
    const alsoEditing = others.filter((p) => p.editing.length > 0);

    // ── La pantalla ─────────────────────────────────────────────────
    const phone = useMediaQuery('(max-width: 767px)');
    const roomy = useMediaQuery('(min-width: 1180px)');
    const wide = useMediaQuery('(min-width: 1440px)');
    const [mode, setMode] = useState<StudioMode>('design');
    const [view, setView] = usePref<FlowView>('imcrm-automation-view', 'cards', FLOW_VIEWS);
    const [libraryPref, setLibraryPref] = usePref<'on' | 'off'>('imcrm-automation-library', 'on', ON_OFF);
    const [panelPref, setPanelPref] = usePref<'on' | 'off'>('imcrm-automation-panel', 'off', ON_OFF);
    const [activityPref, setActivityPref] = usePref<'on' | 'off'>('imcrm-automation-activity', 'off', ON_OFF);
    // En el celular el panel tapa todo: una nueva empieza mostrando el flujo.
    const [selected, setSelected] = useState<string | null>(() => (editing || phone ? null : preset && preset.actions.length > 0 ? '0' : TRIGGER_KEY));
    // El paso recién puesto todavía no «avisa» lo que le falta: se está llenando.
    const [fresh, setFresh] = useState<string | null>(() => (editing ? null : preset && preset.actions.length > 0 ? '0' : TRIGGER_KEY));
    const [tab, setTab] = useState<StepTab>('settings');
    const [noteFocus, setNoteFocus] = useState(0);
    const [addAtEnd, setAddAtEnd] = useState(0);
    const [versionsOpen, setVersionsOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(false);
    const [restored, setRestored] = useState<{ id: number; at: string; secrets: boolean } | null>(null);
    const [quietHint, setQuietHint] = useState<string | null>(null);
    // En pantallas angostas el resumen (la descripción, lo que falta) se abre desde «⋯».
    const [summary, setSummary] = useState(false);

    const select = useCallback((key: string | null): void => {
        setSelected((prev) => {
            if (prev !== key) {
                setTab('settings');
                setFresh(null);
            }
            return key;
        });
    }, []);
    const node = selected && selected !== TRIGGER_KEY ? getNode(state.actions, parsePath(selected) ?? []) : undefined;
    // Un deshacer puede llevarse el paso que estaba elegido.
    useEffect(() => {
        if (selected && selected !== TRIGGER_KEY && !node) setSelected(null);
    }, [selected, node]);

    // ── Cambios en los pasos ────────────────────────────────────────
    /** Cambia el árbol y lleva la selección con el paso (o a `focus`). */
    const changeTree = useCallback(
        (make: (actions: ActionSpec[]) => ActionSpec[] | null, focus?: string | null): void => {
            const prev = stateRef.current.actions;
            const next = make(prev);
            if (!next) return;
            edit((s) => ({ ...s, actions: next }));
            if (focus !== undefined) {
                setSelected(focus);
                setTab('settings');
                return;
            }
            setSelected((key) => {
                const path = key && key !== TRIGGER_KEY ? parsePath(key) : null;
                if (!path) return key;
                const at = followStep(prev, next, path);
                return at ? pathKey(at) : null;
            });
        },
        [edit],
    );
    const insertSteps = useCallback(
        (seq: SeqPath, index: number, steps: ActionSpec[]): void => {
            if (steps.length === 0) return;
            const last = pathKey([...seq, index + steps.length - 1]);
            changeTree((a) => steps.reduce((acc, spec, i) => insertAt(acc, seq, index + i, JSON.parse(JSON.stringify(spec)) as ActionSpec), a), last);
            setFresh(last);
        },
        [changeTree],
    );
    const removeStep = useCallback(
        (path: NodePath): void => {
            changeTree((a) => removeAt(a, path));
            // El foco vuelve al lienzo: si no, se pierde con la tarjeta.
            requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="imcrm-flow-canvas"]')?.focus({ preventScroll: true }));
        },
        [changeTree],
    );
    const duplicateStep = useCallback(
        (path: NodePath): void => changeTree((a) => duplicateAt(a, path), pathKey([...path.slice(0, -1), (path[path.length - 1] as number) + 1])),
        [changeTree],
    );
    const toggleStep = useCallback(
        (path: NodePath): void =>
            changeTree((a) => {
                const spec = getNode(a, path);
                if (!spec) return null;
                const { disabled, ...rest } = spec;
                return updateNode(a, path, disabled ? rest : { ...rest, disabled: true });
            }),
        [changeTree],
    );
    const moveBy = useCallback(
        (path: NodePath, dir: 1 | -1): void => {
            const seq = path.slice(0, -1);
            const i = path[path.length - 1] as number;
            const moved = moveStep(stateRef.current.actions, path, seq, dir === 1 ? i + 2 : i - 1);
            if (!moved || (dir === -1 && i === 0) || (dir === 1 && getNode(stateRef.current.actions, [...seq, i + 1]) === undefined)) return;
            const key = pathKey(moved.path);
            changeTree(() => moved.actions, key);
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="imcrm-flow-canvas"] [data-key="${key}"] button, button[data-key="${key}"]`)?.focus({ preventScroll: true }));
        },
        [changeTree],
    );
    const changeStep = useCallback(
        (path: NodePath, next: ActionSpec): void => edit((s) => ({ ...s, actions: updateNode(s.actions, path, next) }), `step:${pathKey(path)}`),
        [edit],
    );
    const editNote = useCallback(
        (path: NodePath): void => {
            setSelected(pathKey(path));
            setTab('settings');
            setMode('design');
            setNoteFocus((n) => n + 1);
        },
        [],
    );
    const drag = useStepDrag((d, slot) => {
        if (!d.from) {
            insertSteps(slot.seqPath, slot.index, [d.spec]);
            return;
        }
        const moved = moveStep(stateRef.current.actions, d.from, slot.seqPath, slot.index);
        if (moved) changeTree(() => moved.actions, pathKey(moved.path));
    });
    /** Desde la biblioteca: después del paso elegido; si ahí no cabe, al final. */
    const addFromLibrary = (spec: ActionSpec): void => {
        const path = selected && selected !== TRIGGER_KEY ? parsePath(selected) : null;
        if (selected === TRIGGER_KEY) insertSteps([], 0, [spec]);
        else if (path && canPlaceAt(spec, path.slice(0, -1))) insertSteps(path.slice(0, -1), (path[path.length - 1] as number) + 1, [spec]);
        else insertSteps([], state.actions.length, [spec]);
    };

    const histRef = useRef(hist);
    histRef.current = hist;
    const goBack = useCallback((step: 'undo' | 'redo'): void => {
        const h = histRef.current;
        const next = step === 'undo' ? undo(h) : redo(h);
        if (next === h) return;
        setHist(next);
        setRev((r) => r + 1);
        setFresh(null);
        // El paso elegido se sigue por el árbol; si el cambio se lo llevó, no queda ninguno.
        setSelected((key) => {
            const path = key && key !== TRIGGER_KEY ? parsePath(key) : null;
            if (!path) return key;
            const at = followStep(h.present.actions, next.present.actions, path);
            return at ? pathKey(at) : null;
        });
    }, []);

    // ── Lo que falta ────────────────────────────────────────────────
    // La MISMA validación que el servidor al guardar.
    const issues = useMemo(
        () => automationConfigIssues({ trigger_type: state.triggerType, trigger_config: cleanTriggerConfig(state.triggerConfig), actions: state.actions }),
        [state.triggerType, state.triggerConfig, state.actions],
    );
    const shownIssues = useMemo(() => (showAll ? issues : issues.filter((i) => issueStepKey(i.path) !== fresh)), [issues, showAll, fresh]);
    const byStep = useMemo(() => issuesByStep(shownIssues), [shownIssues]);

    // ── Lo que muestran las tarjetas ────────────────────────────────
    const ctx = useMemo<PreviewContext>(() => {
        const timeZone = getTenantTimeZone();
        return {
            fields,
            lists,
            catalog,
            relationPaths: relationPaths.data,
            triggerType: state.triggerType,
            now: new Date(),
            timeZone,
            business: hours.data ? companyCalendar(hours.data.hours, timeZone) : null,
        };
    }, [fields, lists, catalog, relationPaths.data, state.triggerType, hours.data]);

    // Respuestas reales (de «Probar» o del probador de un webhook) por ruta del
    // paso: el selector de variables sugiere sus rutas en los pasos de abajo.
    const [samples, setSamples] = useState<Record<string, unknown>>({});
    const flowValue = useMemo<AutomationFlowValue>(
        () => ({
            actions: state.actions,
            triggerType: state.triggerType,
            samples,
            setSample: (path, body) => setSamples((prev) => ({ ...prev, [path]: body })),
        }),
        [state.actions, state.triggerType, samples],
    );
    const onResponses = useCallback((r: Record<string, unknown>): void => setSamples((prev) => ({ ...prev, ...r })), []);

    // ── Probar e historial, pintados sobre el flujo ─────────────────
    const [test, setTest] = useState<AutomationTestRunResult | null>(null);
    const [run, setRun] = useState<AutomationRunEntity | null>(null);
    // En el celular la prueba ocupa la pantalla; «volver» deja ver el flujo pintado.
    const [paneOpen, setPaneOpen] = useState(true);
    useEffect(() => {
        // Cambió el flujo: lo pintado ya no corresponde.
        setTest(null);
        setRun(null);
    }, [state.actions, state.triggerType, state.triggerConfig]);
    const painted = useMemo(() => {
        if (mode === 'test') return test ? marksFromTest(test) : null;
        if (mode === 'history') return run ? marksFromRun(run, state.actions) : null;
        return null;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- al cambiar los pasos se borran `test` y `run` (arriba)
    }, [mode, test, run]);
    const play = usePlayback(painted, mode === 'test');
    const openMode = (next: StudioMode): void => {
        setMode(next);
        setPaneOpen(true);
        if (next !== 'design') setError(null);
    };
    const openSummary = (): void => {
        openMode('design');
        select(null);
        setSummary(true);
        setPanelPref('on');
    };
    const closePane = (): void => {
        if (phone && painted && paneOpen) setPaneOpen(false);
        else openMode('design');
    };
    const readOnly = mode !== 'design';

    const activityOn = activityPref === 'on' && editing !== null;
    const activity = useAutomationActivity(list.id, editing?.id, activityOn && mode === 'design');
    const activityChanged = activity.data !== undefined && activity.data.shape !== flowShape(state.actions);

    const suggestion = useMemo(() => suggestNext(state.actions, state.triggerType, fields), [state.actions, state.triggerType, fields]);

    // ── Guardar ─────────────────────────────────────────────────────
    const isPending = create.isPending || update.isPending;
    const save = async (): Promise<void> => {
        if (isPending) return;
        setError(null);
        if (state.name.trim() === '') {
            setError(__('Ponle un nombre a la automatización.'));
            document.querySelector<HTMLInputElement>('[data-testid="imcrm-automation-name"]')?.focus();
            return;
        }
        if (state.actions.length === 0) {
            setError(__('Agrega al menos un paso: sin pasos la automatización no hace nada.'));
            return;
        }
        // Seguridad — el mismo tope de pasos que el servidor (contando los anidados).
        const tooMany = automationStepsIssue(state.actions);
        if (tooMany) {
            setError(tooMany);
            return;
        }
        if (state.isActive && issues.length > 0) {
            setShowAll(true);
            setError(
                issues.length === 1
                    ? sprintf(__('%s Complétalo o guárdala pausada.'), describeIssue(issues[0]!))
                    : __('A la automatización le faltan algunas cosas para poder correr (están marcadas en cada paso). Complétalas o guárdala pausada.'),
            );
            setMode('design');
            if (!phone) select(issueStepKey(issues[0]!.path));
            return;
        }
        const payload: CreateAutomationInput = {
            name: state.name.trim(),
            description: state.description.trim() === '' ? null : state.description.trim(),
            trigger_type: state.triggerType,
            // v0.1.263 — sin zona propia corre en la de la empresa; sólo si la
            // empresa todavía no eligió, se usa la del navegador (nunca UTC).
            trigger_config: state.triggerType === 'scheduled' ? cleanTriggerConfig(withScheduleZone(state.triggerConfig)) : cleanTriggerConfig(state.triggerConfig),
            actions: state.actions,
            is_active: state.isActive,
        };
        try {
            if (editing) {
                const input = restored ? { ...payload, restored_from: restored.id } : payload;
                const saveAs = (version: string | undefined, over: Partial<CreateAutomationInput> = {}): Promise<AutomationEntity> =>
                    update.mutateAsync({ id: editing.id, input: { ...input, ...over, ...(version ? { expected_updated_at: versionOf(version) } : {}) } });
                const updated = await saveAs(versionRef.current).catch(async (err: unknown) => {
                    if (!(err instanceof ApiError) || err.code !== 'stale_version') throw err;
                    // Otra persona guardó mientras se editaba. Si sólo la pausó o
                    // la activó, no hay nada que pisar; si cambió el flujo, se
                    // pregunta antes de reemplazarlo.
                    const now = (await api.get<AutomationEntity>(`/lists/${list.id}/automations/${editing.id}`)).data;
                    const seen = JSON.parse(savedJson) as AutomationFormState;
                    const theirs = fromAutomation(now);
                    if (JSON.stringify({ ...theirs, isActive: seen.isActive }) === savedJson) {
                        const mineOnOff = state.isActive !== seen.isActive;
                        return saveAs(now.updated_at, mineOnOff ? {} : { is_active: now.is_active });
                    }
                    const replace = await confirm({
                        title: __('Otra persona cambió esta automatización'),
                        description: __('Mientras la editabas se guardaron otros cambios. Si guardas la tuya, la reemplaza; la otra queda en «Versiones guardadas» por si hay que recuperarla.'),
                        confirmLabel: __('Guardar la mía'),
                        cancelLabel: __('Seguir sin guardar'),
                    });
                    return replace ? saveAs(now.updated_at) : null;
                });
                if (!updated) return;
                versionRef.current = updated.updated_at;
                setRestored(null);
                // v0.1.110 — el servidor puede generar o cambiar el token del webhook
                // de entrada al guardar: se refleja sin recargar (también al deshacer).
                const token = updated?.trigger_config?.webhook_token;
                const withToken = (s: AutomationFormState): AutomationFormState =>
                    typeof token === 'string' && s.triggerType === state.triggerType && s.triggerConfig.webhook_token !== token
                        ? { ...s, triggerConfig: { ...s.triggerConfig, webhook_token: token } }
                        : s;
                // Si la otra persona la pausó (o la activó) y aquí no se tocó, queda como ella la dejó.
                const settle = (s: AutomationFormState): AutomationFormState =>
                    updated.is_active === state.isActive ? withToken(s) : { ...withToken(s), isActive: updated.is_active };
                setHist((h) => mapHistory(h, settle));
                setSavedJson(JSON.stringify(settle(state)));
                toast.success(__('Automatización guardada'));
            } else {
                const created = await create.mutateAsync(payload);
                toast.success(__('Automatización creada'));
                navigate(`${backTo}/${created.id}`, { replace: true });
            }
        } catch (err) {
            if (err instanceof ApiError) {
                const entries = Object.entries(err.errors);
                if (entries.some(([path]) => path.startsWith('actions.') || path.startsWith('trigger_config'))) setShowAll(true);
                const detail = entries.map(([path, message]) => describeIssue({ path, message: String(message) })).join(' · ');
                setError(detail !== '' && detail !== err.message ? `${err.message} — ${detail}` : err.message);
            } else setError(err instanceof Error ? err.message : __('No se pudo guardar.'));
        }
    };

    // ── Teclado de toda la pantalla ─────────────────────────────────
    const saveRef = useRef(save);
    saveRef.current = save;
    useEffect(() => {
        const onKey = (e: KeyboardEvent): void => {
            if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
            // Con una ventana abierta encima, las teclas son de ella.
            if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
            const k = e.key.toLowerCase();
            if (k === 's') {
                e.preventDefault();
                void saveRef.current();
                return;
            }
            // Dentro de un campo, deshacer es el del propio campo.
            if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
            if (k === 'z' || k === 'y') {
                e.preventDefault();
                goBack(k === 'y' || e.shiftKey ? 'redo' : 'undo');
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [goBack]);

    // ── IA, versiones, duplicar y ejecutar ──────────────────────────
    // `?ai=1` (el botón del índice) lo abre al entrar en una automatización nueva.
    const [searchParams, setSearchParams] = useSearchParams();
    const aiStatus = useAutomationAiDraftStatus(list.id);
    const [aiOpen, setAiOpen] = useState(() => !editing && searchParams.get('ai') === '1');
    const [aiNote, setAiNote] = useState<{ result: AutomationAiDraftResult; before: AutomationFormState; changes: string[] } | null>(null);
    useEffect(() => {
        if (searchParams.get('ai') === null) return;
        const next = new URLSearchParams(searchParams);
        next.delete('ai');
        setSearchParams(next, { replace: true });
        // Sólo al entrar: después la URL ya no lo trae.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const aiChange = editing !== null || hasAutomationContent(state, EMPTY_AUTOMATION_STATE.triggerType);
    const aiOff = aiStatus.data && !aiStatus.data.available ? (aiStatus.data.reason ?? __('La IA no está disponible.')) : null;
    const aiLabel = aiChange ? __('Pedir un cambio con IA') : __('Describir con IA');
    const askAi = aiOff === null ? () => setAiOpen(true) : null;
    // Lo que devolvió la IA entra SIN guardar; «Deshacer» vuelve a lo de antes.
    const applyAiDraft = useCallback(
        (result: AutomationAiDraftResult): void => {
            const before = stateRef.current;
            const next = draftToFormState(result.automation);
            const changes = result.mode === 'change' ? describeVersionChanges(formStateAsVersion(before), formStateAsVersion(next), fields, lists, catalog) : [];
            edit(() => next);
            setRev((r) => r + 1);
            setAiNote({ result, before, changes });
            setSelected(null);
            setShowAll(false);
            setError(null);
            setMode('design');
        },
        [edit, fields, lists, catalog],
    );
    const undoAiDraft = (): void => {
        if (!aiNote) return;
        const { before } = aiNote;
        edit(() => before);
        setRev((r) => r + 1);
        setAiNote(null);
        toast.success(__('Listo: volvió a como estaba antes de pedírselo a la IA.'));
    };
    const restoreVersion = (v: AutomationVersion): void => {
        edit((s) => ({
            ...s,
            name: v.name,
            description: v.description ?? '',
            triggerType: v.trigger_type,
            triggerConfig: { ...v.trigger_config },
            actions: JSON.parse(JSON.stringify(v.actions)) as ActionSpec[],
            isActive: v.is_active,
        }));
        setRev((r) => r + 1);
        setRestored({ id: v.id, at: v.created_at, secrets: versionHasSecrets(v) });
        setSelected(null);
        setError(null);
        setMode('design');
        toast.success(__('Versión cargada en el editor: revísala y guarda para aplicarla.'));
    };
    const duplicateThis = async (): Promise<void> => {
        if (!editing) return;
        try {
            const copy = await duplicate.mutateAsync(editing.id);
            // La copia entra al cache ANTES de navegar: si no, el editor la
            // buscaría en el listado viejo y diría «no encontrada».
            qc.setQueryData<AutomationEntity[]>(automationsKeys.forList(list.id), (old) => (old ? [...old.filter((a) => a.id !== copy.id), copy] : [copy]));
            toast.success(__('Copia creada. Quedó pausada: actívala cuando esté lista.'));
            navigate(`${backTo}/${copy.id}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : __('No se pudo duplicar.'));
        }
    };
    const [runningNow, setRunningNow] = useState(false);
    const runNow = async (): Promise<void> => {
        if (!editing) return;
        setRunningNow(true);
        try {
            await api.post(`/lists/${list.id}/automations/${editing.id}/run`, {});
            toast.success(__('En marcha: el resultado aparece en el historial en unos segundos.'));
            const refresh = (): void => void qc.invalidateQueries({ queryKey: [...automationsKeys.all, 'runs'] });
            window.setTimeout(() => {
                refresh();
                openMode('history');
            }, 1500);
            window.setTimeout(refresh, 5000);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : __('No se pudo ejecutar.'));
        } finally {
            setRunningNow(false);
        }
    };
    const close = async (): Promise<void> => {
        if (await confirmLeave()) navigate(backTo);
    };

    // ── Piezas de la barra ──────────────────────────────────────────
    const waitingRuns = editing?.waiting_runs ?? 0;
    const modes: Array<BuilderMode<StudioMode>> = [
        { id: 'design', label: __('Diseñar'), icon: PencilRuler, testId: 'imcrm-automation-design', problem: shownIssues.length > 0 },
        { id: 'test', label: __('Probar'), icon: FlaskConical, testId: 'imcrm-automation-test', tour: 'automation-test' },
        ...(editing ? [{ id: 'history' as const, label: __('Historial'), icon: HistoryIcon, testId: 'imcrm-automation-history', tour: 'automation-history' }] : []),
    ];
    const more: MenuAction[] = [
        ...(phone
            ? [
                  { label: __('Deshacer'), icon: Undo2, onSelect: () => goBack('undo'), disabled: !canUndo(hist), testId: 'imcrm-automation-undo' },
                  { label: __('Rehacer'), icon: Redo2, onSelect: () => goBack('redo'), disabled: !canRedo(hist), testId: 'imcrm-automation-redo' },
                  { label: aiLabel, icon: Sparkles, onSelect: () => setAiOpen(true), disabled: aiOff !== null, testId: 'imcrm-automation-ai' },
                  ...(editing
                      ? [
                            { label: __('Historial'), icon: HistoryIcon, onSelect: () => openMode('history'), testId: 'imcrm-automation-history', separated: true },
                            { label: activityPref === 'on' ? __('Esconder la actividad') : __('Ver la actividad'), icon: Zap, onSelect: () => setActivityPref(activityPref === 'on' ? 'off' : 'on'), testId: 'imcrm-flow-activity' },
                        ]
                      : []),
              ]
            : []),
        { label: __('Descripción'), icon: FileText, onSelect: openSummary, testId: 'imcrm-automation-describe', separated: phone },
        ...(editing
            ? [
                  { label: __('Versiones guardadas'), icon: GitCommitVertical, onSelect: () => setVersionsOpen(true), testId: 'imcrm-automation-versions' },
                  { label: dirty ? __('Duplicar (guarda antes)') : __('Duplicar'), icon: CopyPlus, onSelect: () => void duplicateThis(), disabled: duplicate.isPending || dirty, testId: 'imcrm-automation-duplicate' },
              ]
            : []),
        ...(editing?.trigger_type === 'scheduled'
            ? [{ label: dirty ? __('Ejecutar ahora (guarda antes)') : __('Ejecutar ahora'), icon: Play, onSelect: () => void runNow(), disabled: runningNow || dirty, testId: 'imcrm-automation-run-now' }]
            : []),
        ...(hasHelp ? [{ label: __('Cómo funciona'), icon: CircleHelp, onSelect: () => help.openHelp({ guideId: 'automation-basics' }), testId: 'how-it-works-automation-basics', separated: true }] : []),
    ];
    const nameBox = (
        <InlineName value={state.name} onChange={(v) => edit((s) => ({ ...s, name: v }), 'name')} label={__('Nombre de la automatización')} placeholder={__('Nombre de la automatización')} testId="imcrm-automation-name" />
    );
    const statusText = isPending ? __('Guardando…') : dirty ? __('Cambios sin guardar') : editing ? __('Guardada') : __('Nueva');
    const saveButton = (
        <Button size="sm" onClick={() => void save()} disabled={isPending || (editing !== null && !dirty)} className="imcrm-min-w-[84px] imcrm-gap-1.5" data-tour="automation-save" data-testid="imcrm-automation-save" title={__('Guardar (Ctrl + S)')}>
            {isPending && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
            {isPending ? __('Guardando…') : __('Guardar')}
        </Button>
    );
    const setActive = (next: boolean): void => edit((s) => ({ ...s, isActive: next }));

    // ── El panel de la derecha ──────────────────────────────────────
    const panelPath = selected && selected !== TRIGGER_KEY ? parsePath(selected) : null;
    const panel = (): JSX.Element | null => {
        if (mode === 'test') {
            return (
                <TestPane
                    listId={list.id}
                    automationId={editing?.id}
                    triggerType={state.triggerType}
                    triggerConfig={cleanTriggerConfig(state.triggerConfig)}
                    actions={state.actions}
                    fields={fields}
                    catalog={catalog}
                    selected={selected}
                    onSelect={setSelected}
                    onResult={setTest}
                    onResponses={onResponses}
                    autoRun={state.actions.length > 0}
                    onClose={closePane}
                    phone={phone}
                />
            );
        }
        if (mode === 'history' && editing) {
            return <RunsPane automation={editing} actions={state.actions} picked={run} onPick={setRun} selected={selected} onSelect={setSelected} onClose={closePane} phone={phone} />;
        }
        if (selected === TRIGGER_KEY) {
            return (
                <TriggerPanel
                    key={`trigger:${rev}`}
                    triggerType={state.triggerType}
                    triggerConfig={state.triggerConfig}
                    triggers={triggers}
                    fields={fields}
                    issues={byStep[TRIGGER_KEY] ?? []}
                    onTypeChange={(type) => edit((s) => ({ ...s, triggerType: type, triggerConfig: {} }))}
                    onConfigChange={(triggerConfig) => edit((s) => ({ ...s, triggerConfig }), 'trigger')}
                    onClose={() => select(null)}
                    phone={phone}
                />
            );
        }
        if (panelPath && node) {
            return (
                <StepPanel
                    key={`${selected}:${rev}`}
                    path={panelPath}
                    actions={state.actions}
                    listId={list.id}
                    automationId={editing?.id}
                    triggerType={state.triggerType}
                    triggerConfig={cleanTriggerConfig(state.triggerConfig)}
                    catalog={catalog}
                    ctx={ctx}
                    issues={byStep[selected!] ?? []}
                    tab={tab}
                    onTabChange={setTab}
                    onChange={(next) => changeStep(panelPath, next)}
                    onDuplicate={() => duplicateStep(panelPath)}
                    onRemove={() => removeStep(panelPath)}
                    onToggleDisabled={() => toggleStep(panelPath)}
                    onMove={(dir) => moveBy(panelPath, dir)}
                    onClose={() => select(null)}
                    noteFocus={noteFocus}
                    phone={phone}
                />
            );
        }
        if (!summary && phone) return null;
        return (
            <SummaryPanel
                description={state.description}
                onDescription={(v) => edit((s) => ({ ...s, description: v }), 'description')}
                steps={countAutomationSteps(state.actions)}
                issues={shownIssues}
                onSelect={select}
                onAskAi={!aiNote && !aiChange ? askAi : null}
                onCollapse={() => {
                    setSummary(false);
                    if (!phone) setPanelPref('off');
                }}
            />
        );
    };
    const showPanel = phone ? (mode === 'design' ? selected !== null || summary : paneOpen) : panelPref === 'on' || mode !== 'design' || selected !== null;
    const panelNode = showPanel ? panel() : null;

    // ── Avisos bajo la barra ────────────────────────────────────────
    const notices = (error || (alsoEditing.length > 0 && !readOnly) || aiNote || restored || (editing?.is_active && !state.isActive && waitingRuns > 0)) && (
        <div className="imcrm-flex imcrm-max-h-[38vh] imcrm-shrink-0 imcrm-flex-col imcrm-gap-2 imcrm-overflow-y-auto imcrm-border-0 imcrm-border-b imcrm-border-solid imcrm-border-border imcrm-bg-card imcrm-px-3 imcrm-py-2">
            {error && (
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-bg-destructive/10 imcrm-px-3 imcrm-py-2 imcrm-text-[13px] imcrm-leading-5 imcrm-text-destructive" role="alert" data-testid="imcrm-automation-error">
                    <AlertCircle className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                    <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-48">{error}</span>
                    {state.isActive && issues.length > 0 && (
                        <Button
                            size="sm"
                            variant="outline"
                            className="imcrm-h-7 imcrm-shrink-0"
                            onClick={() => {
                                setActive(false);
                                setError(null);
                            }}
                        >
                            {__('Dejarla pausada')}
                        </Button>
                    )}
                    <Button size="icon" variant="ghost" className="imcrm-h-7 imcrm-w-7 imcrm-shrink-0" aria-label={__('Cerrar el aviso')} onClick={() => setError(null)}>
                        <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    </Button>
                </div>
            )}
            {alsoEditing.length > 0 && !readOnly && (
                <p className="imcrm-m-0 imcrm-rounded-lg imcrm-bg-warning/10 imcrm-px-3 imcrm-py-2 imcrm-text-[12.5px] imcrm-leading-5" data-testid="presence-automation-note">
                    {sprintf(
                        alsoEditing.length === 1
                            ? /* translators: %s: nombre */ __('%s también tiene cambios sin guardar aquí. Pónganse de acuerdo antes de guardar: sólo queda una de las dos versiones.')
                            : /* translators: %s: nombres */ __('%s también tienen cambios sin guardar aquí. Pónganse de acuerdo antes de guardar: sólo queda una de las versiones.'),
                        namesText(alsoEditing),
                    )}
                </p>
            )}
            {aiNote && <AutomationAiDraftNote result={aiNote.result} changes={aiNote.changes} onUndo={undoAiDraft} onAskChange={askAi} onClose={() => setAiNote(null)} />}
            {restored && (
                <p className="imcrm-m-0 imcrm-rounded-lg imcrm-bg-info/10 imcrm-px-3 imcrm-py-2 imcrm-text-[12.5px] imcrm-leading-5" data-testid="imcrm-restored-note">
                    {sprintf(__('Cargaste la versión del %s. Revísala y guarda para aplicarla (queda en el historial).'), formatDateTime(parseUtcDate(restored.at)))}
                    {restored.secrets && ` ${__('Los secretos no se guardan en las versiones: al guardar se conservan los actuales de cada paso.')}`}
                </p>
            )}
            {editing?.is_active && !state.isActive && waitingRuns > 0 && (
                <p className="imcrm-m-0 imcrm-rounded-lg imcrm-bg-warning/10 imcrm-px-3 imcrm-py-2 imcrm-text-[12.5px] imcrm-leading-5" data-testid="imcrm-pause-waiting-note">
                    {sprintf(
                        _n(
                            'Hay %d corrida en espera: al guardarla pausada se cancela y no se retoma al reactivarla.',
                            'Hay %d corridas en espera: al guardarla pausada se cancelan y no se retoman al reactivarla.',
                            waitingRuns,
                        ),
                        waitingRuns,
                    )}
                </p>
            )}
        </div>
    );

    const barTitle = mode === 'history' ? (run ? sprintf(__('Corrida del %s'), formatDateTime(parseUtcDate(run.started_at ?? run.created_at))) : '') : test?.record ? sprintf(__('Prueba con «%s»'), test.record.title) : __('Prueba');
    const overStage = painted ? (
        <TestBar title={barTitle} painted={painted} play={play} />
    ) : mode === 'history' && run ? (
        <div className="afx-glass afx-pill" data-tone="warn" role="status" data-solid>
            {__('Los pasos cambiaron después de esa corrida: su detalle está en el panel.')}
        </div>
    ) : activityOn && !readOnly ? (
        <ActivityPill activity={activity.data ?? null} changed={activityChanged} />
    ) : null;

    return (
        <AutomationEditorListContext.Provider value={list.id}>
            <AutomationEditorAutomationContext.Provider value={editing?.id}>
                <AutomationFlowContext.Provider value={flowValue}>
                    <div className="imcrm-fixed imcrm-inset-0 imcrm-z-40 imcrm-flex imcrm-flex-col imcrm-bg-background imcrm-text-foreground" data-testid="automation-editor">
                        <h1 className="imcrm-sr-only">{state.name.trim() || __('Nueva automatización')}</h1>
                        {phone ? (
                            <BuilderMobileTopBar
                                onClose={() => void close()}
                                name={nameBox}
                                statusText={`${state.isActive ? __('Activa') : __('Pausada')} · ${statusText}`}
                                published={state.isActive}
                                more={
                                    <>
                                        <PresenceAvatars people={others} compact />
                                        <ActiveSwitch active={state.isActive} onChange={setActive} compact />
                                        <MoreMenu actions={more} testId="imcrm-automation-more" />
                                    </>
                                }
                                save={saveButton}
                            />
                        ) : (
                            <BuilderTopBar
                                kindIcon={Zap}
                                kindLabel={__('Automatización')}
                                onClose={() => void close()}
                                name={
                                    <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                                        {nameBox}
                                        <span className="imcrm-truncate imcrm-px-2 imcrm-text-[11px] imcrm-leading-3 imcrm-text-muted-foreground" data-testid="imcrm-automation-status">
                                            {list.name} · <span className={dirty ? 'imcrm-font-medium imcrm-text-[hsl(var(--imcrm-warning-ink))]' : undefined}>{statusText}</span>
                                        </span>
                                    </span>
                                }
                                modes={<BuilderModeSwitch modes={modes} value={mode} onChange={openMode} compact={!roomy} />}
                                actions={
                                    <>
                                        <PresenceAvatars people={others} compact={!wide} />
                                        <Button variant="ghost" size="icon" aria-label={__('Deshacer')} title={__('Deshacer (Ctrl + Z)')} disabled={!canUndo(hist)} onClick={() => goBack('undo')} data-testid="imcrm-automation-undo">
                                            <Undo2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                        </Button>
                                        <Button variant="ghost" size="icon" aria-label={__('Rehacer')} title={__('Rehacer (Ctrl + Shift + Z)')} disabled={!canRedo(hist)} onClick={() => goBack('redo')} data-testid="imcrm-automation-redo">
                                            <Redo2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                        </Button>
                                        <span title={aiOff ?? (wide ? undefined : aiLabel)} className="imcrm-inline-flex">
                                            <Button
                                                variant="ghost"
                                                size={wide ? 'sm' : 'icon'}
                                                className="imcrm-gap-1.5 imcrm-text-primary hover:imcrm-bg-primary/10 hover:imcrm-text-primary"
                                                onClick={() => setAiOpen(true)}
                                                disabled={aiOff !== null}
                                                aria-label={aiLabel}
                                                data-testid="imcrm-automation-ai"
                                                data-tour="automation-ai-describe"
                                            >
                                                <Sparkles className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                                {wide && aiLabel}
                                            </Button>
                                        </span>
                                        <span className="imcrm-mx-1 imcrm-inline-flex">
                                            <ActiveSwitch active={state.isActive} onChange={setActive} />
                                        </span>
                                        {saveButton}
                                        <MoreMenu actions={more} testId="imcrm-automation-more" />
                                    </>
                                }
                            />
                        )}
                        {notices}

                        <div className="imcrm-relative imcrm-flex imcrm-min-h-0 imcrm-flex-1">
                            {roomy && libraryPref === 'on' && mode === 'design' && (
                                <StepLibrary
                                    catalog={catalog}
                                    exclude={excludedActionsAt(panelPath ? panelPath.slice(0, -1) : [])}
                                    onAdd={addFromLibrary}
                                    drag={drag}
                                    onAskAi={askAi}
                                    onCollapse={() => setLibraryPref('off')}
                                />
                            )}
                            <div className="imcrm-relative imcrm-min-h-0 imcrm-min-w-0 imcrm-flex-1">
                                {phone ? (
                                    <PhoneFlow
                                        actions={state.actions}
                                        triggerType={state.triggerType}
                                        triggerConfig={state.triggerConfig}
                                        ctx={ctx}
                                        catalog={catalog}
                                        issues={readOnly ? {} : byStep}
                                        readOnly={readOnly}
                                        marks={play.marks}
                                        runningKey={play.runningKey}
                                        activity={activityOn && !readOnly && !activityChanged ? (activity.data ?? null) : null}
                                        suggestion={suggestion && suggestion.id !== quietHint ? suggestion : null}
                                        onDismissSuggestion={() => setQuietHint(suggestion?.id ?? null)}
                                        selected={selected}
                                        onSelect={(key) => {
                                            select(key);
                                            if (readOnly) setPaneOpen(true);
                                        }}
                                        onInsert={insertSteps}
                                        onEditNote={editNote}
                                        onAskAi={askAi}
                                        addAtEnd={addAtEnd}
                                    />
                                ) : (
                                    <FlowCanvas
                                        view={view}
                                        onViewChange={setView}
                                        actions={state.actions}
                                        triggerType={state.triggerType}
                                        triggerConfig={state.triggerConfig}
                                        ctx={ctx}
                                        catalog={catalog}
                                        selected={selected}
                                        onSelect={select}
                                        issues={readOnly ? {} : byStep}
                                        readOnly={readOnly}
                                        marks={play.marks}
                                        runningKey={play.runningKey}
                                        activity={activityOn && !activityChanged ? (activity.data ?? null) : null}
                                        activityOn={activityOn && !readOnly}
                                        onToggleActivity={editing && !readOnly ? () => setActivityPref(activityPref === 'on' ? 'off' : 'on') : null}
                                        suggestion={suggestion && suggestion.id !== quietHint ? suggestion : null}
                                        onDismissSuggestion={() => setQuietHint(suggestion?.id ?? null)}
                                        drag={drag}
                                        onInsert={insertSteps}
                                        onRemove={removeStep}
                                        onDuplicate={duplicateStep}
                                        onToggleDisabled={toggleStep}
                                        onMove={moveBy}
                                        onEditNote={editNote}
                                        onTest={() => openMode('test')}
                                        onAskAi={askAi}
                                        top={overStage}
                                        corner={
                                            !showPanel ? (
                                                <Button variant="outline" size="sm" className="imcrm-gap-1.5 imcrm-bg-card imcrm-shadow-imcrm-sm" onClick={() => setPanelPref('on')} data-testid="imcrm-panel-open">
                                                    <PanelRightOpen className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                                    {__('Resumen')}
                                                    {shownIssues.length > 0 && (
                                                        <span className="imcrm-rounded-full imcrm-bg-warning/20 imcrm-px-1.5 imcrm-text-[11px] imcrm-font-semibold imcrm-tabular-nums imcrm-text-[hsl(var(--imcrm-warning-ink))]" title={__('Cosas que faltan')}>
                                                            {shownIssues.length}
                                                        </span>
                                                    )}
                                                </Button>
                                            ) : null
                                        }
                                    />
                                )}
                                {!phone && roomy && libraryPref === 'off' && mode === 'design' && (
                                    <Button variant="outline" size="sm" className="imcrm-absolute imcrm-left-3 imcrm-top-3 imcrm-gap-1.5 imcrm-bg-card imcrm-shadow-imcrm-sm" onClick={() => setLibraryPref('on')} data-testid="imcrm-library-open">
                                        <PanelLeftOpen className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                        {__('Pasos')}
                                    </Button>
                                )}
                            </div>
                            {panelNode && (
                                <div
                                    className={cn(
                                        'imcrm-min-h-0 imcrm-bg-card',
                                        phone
                                            ? 'imcrm-absolute imcrm-inset-0 imcrm-z-20'
                                            : 'imcrm-w-[min(372px,46%)] imcrm-shrink-0 imcrm-border-0 imcrm-border-l imcrm-border-solid imcrm-border-border',
                                    )}
                                    data-testid="imcrm-studio-panel"
                                >
                                    {panelNode}
                                </div>
                            )}
                        </div>

                        {phone && !panelNode && (
                            <PhoneBar
                                mode={mode}
                                painted={painted !== null}
                                title={barTitle}
                                onAdd={() => setAddAtEnd((n) => n + 1)}
                                onTest={() => openMode('test')}
                                onDetail={() => setPaneOpen(true)}
                                onExit={() => openMode('design')}
                            />
                        )}
                    </div>

                    <AutomationAiDraftDialog
                        open={aiOpen}
                        onOpenChange={setAiOpen}
                        listId={list.id}
                        listName={list.name}
                        fields={fields}
                        current={aiChange ? formStateToCurrent(state, editing?.id) : null}
                        status={aiStatus.data}
                        onResult={applyAiDraft}
                    />
                    {editing && (
                        <AutomationVersionsSheet
                            open={versionsOpen}
                            onOpenChange={setVersionsOpen}
                            listId={list.id}
                            automationId={editing.id}
                            fields={fields}
                            lists={lists}
                            catalog={catalog}
                            relationPaths={relationPaths.data}
                            onRestore={restoreVersion}
                        />
                    )}
                </AutomationFlowContext.Provider>
            </AutomationEditorAutomationContext.Provider>
        </AutomationEditorListContext.Provider>
    );
}

/** «Activa / Pausada»: se aplica al guardar. */
function ActiveSwitch({ active, onChange, compact }: { active: boolean; onChange: (v: boolean) => void; compact?: boolean }): JSX.Element {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={active}
            aria-label={active ? __('Activa: toca para pausarla') : __('Pausada: toca para activarla')}
            title={active ? __('Activa: toca para pausarla (se aplica al guardar)') : __('Pausada: toca para activarla (se aplica al guardar)')}
            onClick={() => onChange(!active)}
            data-tour="automation-active"
            data-testid="imcrm-automation-active"
            className={cn(
                'imcrm-flex imcrm-shrink-0 imcrm-cursor-pointer imcrm-items-center imcrm-gap-2 imcrm-rounded-full imcrm-border imcrm-border-solid imcrm-py-1 imcrm-pl-1.5 imcrm-text-[12px] imcrm-font-medium imcrm-transition-colors',
                compact ? 'imcrm-min-h-9 imcrm-pr-1.5' : 'imcrm-pr-3',
                active ? 'imcrm-border-success/30 imcrm-bg-success/10 imcrm-text-success' : 'imcrm-border-border imcrm-bg-muted imcrm-text-muted-foreground',
            )}
        >
            <span className={cn('imcrm-relative imcrm-inline-flex imcrm-h-4 imcrm-w-7 imcrm-items-center imcrm-rounded-full imcrm-transition-colors', active ? 'imcrm-bg-success' : 'imcrm-bg-border')} aria-hidden>
                <span className={cn('imcrm-inline-block imcrm-h-3 imcrm-w-3 imcrm-rounded-full imcrm-bg-white imcrm-shadow imcrm-transition-transform', active ? 'imcrm-translate-x-3.5' : 'imcrm-translate-x-0.5')} />
            </span>
            {!compact && (active ? __('Activa') : __('Pausada'))}
        </button>
    );
}

/** La barra de abajo en el celular. */
function PhoneBar({ mode, painted, title, onAdd, onTest, onDetail, onExit }: { mode: StudioMode; painted: boolean; title: string; onAdd: () => void; onTest: () => void; onDetail: () => void; onExit: () => void }): JSX.Element {
    return (
        <nav
            aria-label={__('Acciones de la automatización')}
            className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-2 imcrm-border-0 imcrm-border-t imcrm-border-solid imcrm-border-border imcrm-bg-card imcrm-px-3 imcrm-pt-2 imcrm-pb-[max(8px,env(safe-area-inset-bottom))]"
            data-testid="imcrm-phone-bar"
        >
            {mode === 'design' ? (
                <>
                    <Button variant="outline" className="imcrm-h-11 imcrm-flex-1 imcrm-gap-2" onClick={onAdd}>
                        <Plus className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        {__('Agregar paso')}
                    </Button>
                    <Button className="imcrm-h-11 imcrm-flex-1 imcrm-gap-2" onClick={onTest} data-tour="automation-test" data-testid="imcrm-automation-test">
                        <FlaskConical className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        {__('Probar')}
                    </Button>
                </>
            ) : (
                <>
                    <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-[13px] imcrm-font-medium">{painted ? title : __('Sin resultado')}</span>
                    <Button variant="outline" className="imcrm-h-11" onClick={onDetail}>
                        {__('Ver detalle')}
                    </Button>
                    <Button className="imcrm-h-11" onClick={onExit}>
                        {__('Listo')}
                    </Button>
                </>
            )}
        </nav>
    );
}
