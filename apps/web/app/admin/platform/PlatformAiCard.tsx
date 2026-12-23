import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_AI_EFFORT, DEFAULT_AI_MODEL_CHOICE, type AiEffort } from '@imagina-base/shared';
import { KeyRound, Sparkles } from 'lucide-react';

import { api } from '@/cloud/session';
import { AiEffortSelect } from '@/cloud/components/AiEffortSelect';
import { AiModelSelect } from '@/cloud/components/AiModelSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { effortLevelsForChoice } from '@/lib/aiModels';
import { CloudApiError } from '@/lib/cloud/client';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';

/**
 * Consola de plataforma → Asistente IA (ADR-S21). El operador decide:
 * el interruptor GENERAL, la clave del proveedor (cifrada; nunca vuelve),
 * el modelo por defecto y las dos políticas comerciales — compartir su
 * clave con las empresas (con la cuota mensual del plan) y/o permitir que
 * cada empresa cargue la suya (BYOK, sin cuota). "Probar" hace una llamada
 * mínima con la clave tipeada (o la guardada) antes de confiar en ella.
 */
export function PlatformAiCard(): JSX.Element | null {
    const qc = useQueryClient();
    const q = useQuery({ queryKey: ['platform-ai'], queryFn: () => api.platformAiGet(), retry: false });
    // v0.1.305 — los modelos que ve la clave de la plataforma, consultados a Anthropic.
    const models = useQuery({ queryKey: ['platform-ai-models'], queryFn: () => api.platformAiModels(), retry: false, enabled: q.isSuccess });
    const refreshModels = useMutation({
        mutationFn: () => api.platformAiModels(true),
        onSuccess: (cat) => qc.setQueryData(['platform-ai-models'], cat),
    });

    const [enabled, setEnabled] = useState(false);
    const [apiKey, setApiKey] = useState('');
    const [model, setModel] = useState<string>(DEFAULT_AI_MODEL_CHOICE);
    const [effort, setEffort] = useState<AiEffort>(DEFAULT_AI_EFFORT);
    const [share, setShare] = useState(true);
    const [allowOwn, setAllowOwn] = useState(true);
    const [importMonthly, setImportMonthly] = useState('3');
    const [suggestMonthly, setSuggestMonthly] = useState('5');
    const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

    useEffect(() => {
        const s = q.data;
        if (!s) return;
        setEnabled(s.enabled);
        setModel(s.model);
        setEffort(s.effort);
        setShare(s.share_platform_key);
        setAllowOwn(s.allow_tenant_keys);
        setImportMonthly(String(s.import_ai_monthly ?? 3));
        setSuggestMonthly(String(s.list_suggest_ai_monthly ?? 5));
        setApiKey('');
    }, [q.data]);

    const save = useMutation({
        mutationFn: () =>
            api.platformAiSet({
                enabled,
                model,
                effort,
                share_platform_key: share,
                allow_tenant_keys: allowOwn,
                import_ai_monthly: Math.max(0, Math.min(1000, Math.round(Number(importMonthly) || 0))),
                list_suggest_ai_monthly: Math.max(0, Math.min(1000, Math.round(Number(suggestMonthly) || 0))),
                ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
            }),
        onSuccess: () => {
            setNotice({ kind: 'ok', text: __('Configuración guardada.') });
            void qc.invalidateQueries({ queryKey: ['platform-ai'] });
            void qc.invalidateQueries({ queryKey: ['platform-ai-models'] });
        },
        onError: (err) => setNotice({ kind: 'err', text: err instanceof CloudApiError || err instanceof Error ? err.message : __('No se pudo guardar') }),
    });
    const clearKey = useMutation({
        mutationFn: () => api.platformAiSet({ clear_key: true }),
        onSuccess: () => {
            setNotice({ kind: 'ok', text: __('Clave eliminada.') });
            void qc.invalidateQueries({ queryKey: ['platform-ai'] });
            void qc.invalidateQueries({ queryKey: ['platform-ai-models'] });
        },
    });
    const test = useMutation({
        mutationFn: () => api.platformAiTest(apiKey.trim() || undefined),
        onSuccess: (r) => {
            setNotice({ kind: r.ok ? 'ok' : 'err', text: r.message });
            if (!apiKey.trim()) void qc.invalidateQueries({ queryKey: ['platform-ai-models'] });
        },
        onError: (err) => setNotice({ kind: 'err', text: err instanceof Error ? err.message : __('No se pudo probar') }),
    });

    if (loadFailed(q)) return null;
    const s = q.data;

    return (
        <Card data-testid="imcrm-platform-ai">
            <CardHeader>
                <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                    <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                        <Sparkles className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    </span>
                    <div className="imcrm-min-w-0 imcrm-flex-1">
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                            <CardTitle>{__('Asistente IA')}</CardTitle>
                            {s && (
                                <Badge dot variant={s.enabled && s.has_key ? 'success' : s.enabled ? 'warning' : 'secondary'}>
                                    {s.enabled ? (s.has_key ? __('Activo') : __('Activo, sin clave')) : __('Desactivado')}
                                </Badge>
                            )}
                        </div>
                        <CardDescription>
                            {__('Clave del proveedor (Anthropic), modelo por defecto y cómo la pagan las empresas: con tu clave y la cuota mensual de su plan, con la suya propia, o ambas.')}
                        </CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="imcrm-space-y-5 imcrm-pt-0">
                <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                    <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} data-testid="imcrm-pai-enabled" />
                    <span className="imcrm-font-medium">{__('Asistente habilitado en la plataforma')}</span>
                </label>

                <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-p-3">
                    <legend className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-px-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                        <KeyRound className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Clave de la plataforma')}
                    </legend>
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                        {s?.has_key ? (
                            <Badge variant={s.key_unreadable ? 'destructive' : 'success'}>
                                {s.key_unreadable ? __('Clave guardada ilegible') : `${__('Clave guardada')} ${s.key_hint ?? ''}`}
                            </Badge>
                        ) : (
                            <Badge variant="secondary">{__('Sin clave')}</Badge>
                        )}
                        {s?.key_unreadable && (
                            <span className="imcrm-text-xs imcrm-text-destructive">
                                {__('No descifra con la SECRETS_KEY actual del servidor: escríbela de nuevo.')}
                            </span>
                        )}
                        {s?.has_key && (
                            <Button variant="ghost" size="sm" onClick={() => clearKey.mutate()} disabled={clearKey.isPending}>
                                {__('Quitar')}
                            </Button>
                        )}
                    </div>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                        <Label htmlFor="pai-key" className="imcrm-text-xs">{s?.has_key ? __('Reemplazar la clave') : __('Clave de API')}</Label>
                        <div className="imcrm-flex imcrm-gap-2">
                            <Input
                                id="pai-key"
                                type="password"
                                autoComplete="off"
                                value={apiKey}
                                onChange={(e) => setApiKey(e.target.value)}
                                placeholder="sk-ant-…"
                                className="imcrm-font-mono"
                                data-testid="imcrm-pai-key"
                            />
                            <Button variant="outline" onClick={() => test.mutate()} disabled={test.isPending || (!apiKey.trim() && !s?.has_key)} data-testid="imcrm-pai-test">
                                {test.isPending ? __('Probando…') : __('Probar')}
                            </Button>
                        </div>
                        <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                            {__('Se guarda cifrada (SECRETS_KEY). También se puede fijar por env con AI_API_KEY como respaldo.')}
                        </span>
                    </div>
                </fieldset>

                <AiModelSelect
                    id="pai-model"
                    label={__('Modelo por defecto')}
                    value={model}
                    onChange={setModel}
                    catalog={models.data}
                    refreshing={refreshModels.isPending}
                    onRefresh={() => refreshModels.mutate()}
                    hint={__('Cada empresa puede elegir otro en sus Ajustes. Con «el más reciente» el asistente pasa solo a cada modelo nuevo que publique Anthropic.')}
                    testId="imcrm-pai-model"
                />

                <AiEffortSelect
                    id="pai-effort"
                    value={effort}
                    onChange={(v) => v !== '' && setEffort(v)}
                    levels={effortLevelsForChoice(model, models.data)}
                    hint={__('Cuánto piensa el asistente antes de responder. Más esfuerzo da respuestas más cuidadas en pedidos complejos, pero más lentas y con más consumo de tu clave. Vale para las empresas que usan tu clave; las que usan la suya eligen el propio.')}
                    testId="imcrm-pai-effort"
                />

                <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                    <legend className="imcrm-mb-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                        {__('Cómo lo usan las empresas')}
                    </legend>
                    <label className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-sm">
                        <input type="checkbox" className="imcrm-mt-0.5" checked={share} onChange={(e) => setShare(e.target.checked)} data-testid="imcrm-pai-share" />
                        <span>
                            <span className="imcrm-font-medium">{__('Compartir la clave de la plataforma')}</span>
                            <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                                {__('Las empresas usan tu clave con la cuota mensual de su plan (columna "IA/mes" en Planes). Los pedidos los pagas tú.')}
                            </span>
                        </span>
                    </label>
                    <label className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-text-sm">
                        <input type="checkbox" className="imcrm-mt-0.5" checked={allowOwn} onChange={(e) => setAllowOwn(e.target.checked)} data-testid="imcrm-pai-allow-own" />
                        <span>
                            <span className="imcrm-font-medium">{__('Permitir claves propias por empresa')}</span>
                            <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                                {__('Cada empresa puede cargar su clave en Ajustes → Asistente IA: sin cuota y a su cargo.')}
                            </span>
                        </span>
                    </label>
                    {!share && !allowOwn && (
                        <p className="imcrm-text-xs imcrm-text-warning">{__('Con las dos apagadas ninguna empresa puede usar el asistente.')}</p>
                    )}
                </fieldset>

                {/* v0.1.339 (ADR-S88) — cupo aparte para «Crear desde un archivo». */}
                <label className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-text-sm" htmlFor="pai-import-monthly">
                    <span className="imcrm-font-medium">{__('Análisis con IA para crear listas desde un archivo')}</span>
                    <span className="imcrm-flex imcrm-items-center imcrm-gap-2">
                        <Input
                            id="pai-import-monthly"
                            type="number"
                            min={0}
                            max={1000}
                            value={importMonthly}
                            onChange={(e) => setImportMonthly(e.target.value)}
                            className="imcrm-h-8 imcrm-w-24"
                            data-testid="imcrm-pai-import-monthly"
                        />
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">{__('por empresa y por mes')}</span>
                    </span>
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Un cupo aparte de la cuota del plan, para que cualquier empresa pueda empezar subiendo su planilla (aunque su plan no incluya IA). Se usa tu clave; 0 lo apaga. Las empresas con clave propia no tienen tope.')}
                    </span>
                </label>

                {/* v0.1.341 (ADR-S89) — cupo aparte para «Recomendar con IA» en una lista. */}
                <label className="imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-text-sm" htmlFor="pai-suggest-monthly">
                    <span className="imcrm-font-medium">{__('Sugerencias con IA para una lista')}</span>
                    <span className="imcrm-flex imcrm-items-center imcrm-gap-2">
                        <Input
                            id="pai-suggest-monthly"
                            type="number"
                            min={0}
                            max={1000}
                            value={suggestMonthly}
                            onChange={(e) => setSuggestMonthly(e.target.value)}
                            className="imcrm-h-8 imcrm-w-24"
                            data-testid="imcrm-pai-suggest-monthly"
                        />
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">{__('análisis por empresa y por mes')}</span>
                    </span>
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('El botón «Recomendar con IA» del panel de sugerencias de cada lista: un análisis a pedido, que queda guardado. Cupo aparte de la cuota del plan; 0 deja sólo las sugerencias sin IA. Las empresas con clave propia no tienen tope.')}
                    </span>
                </label>

                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <Button onClick={() => save.mutate()} disabled={save.isPending || !s} data-testid="imcrm-pai-save">
                        {save.isPending ? __('Guardando…') : __('Guardar')}
                    </Button>
                    {notice && (
                        <span className={notice.kind === 'ok' ? 'imcrm-text-xs imcrm-text-success' : 'imcrm-text-xs imcrm-text-destructive'} data-testid="imcrm-pai-notice">
                            {notice.text}
                        </span>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
