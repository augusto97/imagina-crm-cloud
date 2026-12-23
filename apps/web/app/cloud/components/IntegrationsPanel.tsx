import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import {
    INTEGRATIONS,
    INTEGRATION_CATEGORY_LABEL,
    INTEGRATION_RETIRING,
    integrationDef,
    integrationMissingScopes,
    isGoogleWorkspaceBlockError,
    isMsConsentError,
    isSmsProvider,
    moduleForIntegration,
    readDisabledModules,
    type Connection,
    type IntegrationDef,
    type IntegrationKey,
    type IntegrationPolicy,
    type IntegrationsOverview,
} from '@imagina-base/shared';
import { ArrowRightLeft, CalendarDays, Check, ChevronDown, ChevronRight, EyeOff, Globe, Lock, HardDrive, MessageCircle, MessageSquareText, Pencil, RefreshCw, Settings2, ShieldCheck, Wallet, X } from 'lucide-react';

import { ConnectorsPanel } from '@/cloud/components/ConnectorsPanel';
import { ConnectionSwapDialog, swapTargetsFor } from '@/cloud/components/ConnectionSwapDialog';
import { IntegrationKeyDialog } from '@/cloud/components/IntegrationKeyDialog';
import { IntegrationLogo } from '@/cloud/components/IntegrationLogo';
import { GoogleWorkspaceAdminDialog } from '@/cloud/components/GoogleWorkspaceAdminDialog';
import { MsAdminConsentDialog } from '@/cloud/components/MsAdminConsentDialog';
import { WordpressConnectDialog } from '@/cloud/components/WordpressConnectDialog';
import { api, useSession } from '@/cloud/session';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { automationsKeys } from '@/hooks/useAutomations';
import { listsKeys } from '@/hooks/useLists';
import { CloudApiError } from '@/lib/cloud/client';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { PlanModuleNotice } from '@/components/PlanModuleNotice';

/**
 * Integraciones (v0.1.203, ADR-S22 fase 4) — la galería de apps.
 *
 * Reemplaza a la sección técnica de Conectores como cara principal: la persona
 * ve el logo de la app, toca «Conectar», autoriza con SU cuenta (o pega una
 * clave, para WhatsApp y Telegram) y la app queda lista para usar en las
 * automatizaciones con acciones ya armadas. Lo técnico —client ids, scopes,
 * URLs de tokens— lo resolvió el operador una sola vez en Plataforma.
 *
 * La API personalizada (cualquier servicio con su URL, cabeceras y método)
 * sigue existiendo, plegada al final bajo «Avanzado»: es la salida para lo
 * que no está en la galería, no el camino de todos los días.
 */
export function IntegrationsPanel(): JSX.Element | null {
    const qc = useQueryClient();
    const confirm = useConfirm();
    const tenantId = useSession((s) => s.activeTenantId);
    const [params, setParams] = useSearchParams();
    // v0.1.363 — `consent`: Microsoft devolvió «Se necesita la aprobación del
    // administrador» para esa app; el aviso ofrece crear el enlace para TI.
    // v0.1.384 — `google`: Google Workspace bloqueó la app; el aviso ofrece el mensaje para TI.
    const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string; consent?: MsApp; google?: IntegrationKey } | null>(null);
    const [adminConsent, setAdminConsent] = useState<MsApp | null>(null);
    const [googleAdmin, setGoogleAdmin] = useState<IntegrationKey | null>(null);
    const [dialog, setDialog] = useState<{ def: IntegrationDef; connection: Connection | null } | null>(null);
    // v0.1.400 — «Reemplazar en automatizaciones» / «Pasar a otra conexión».
    const [swap, setSwap] = useState<{ target: Connection | null; from: Connection | null } | null>(null);
    // v0.1.333 — WordPress se conecta en un clic con su pantalla «Autorizar aplicación».
    const [wpDialog, setWpDialog] = useState<{ connection: Connection | null } | null>(null);
    const [advanced, setAdvanced] = useState(false);
    // v0.1.338 (ADR-S87) — las apps que el plan no incluye se ven con candado.
    // (se selecciona el arreglo del store tal cual: uno nuevo en cada lectura re-dibujaría sin fin)
    const offRaw = useSession((st) => st.memberships.find((m) => m.tenant_id === st.activeTenantId)?.disabled_modules);
    const offModules = readDisabledModules(offRaw ?? []);

    const overview = useQuery({
        queryKey: ['integrations-overview', tenantId],
        queryFn: () => api.integrationsOverview(),
        retry: false,
    });
    const list = useQuery({
        queryKey: ['connections', tenantId],
        queryFn: () => api.connectionsList(),
        retry: false,
    });

    /**
     * Vuelta del proveedor: el callback del backend redirige aquí con el
     * resultado. Se muestra y se limpian los parámetros para que no quede
     * pegado en el historial ni reaparezca al recargar.
     */
    const oauthResult = params.get('oauth');
    useEffect(() => {
        if (!oauthResult) return;
        const msg = params.get('msg') ?? '';
        const app = params.get('app');
        const consent = (app === 'outlook' || app === 'teams') && isMsConsentError(msg) ? app : undefined;
        const googleApp = app && isGoogleApp(app) && isGoogleWorkspaceBlockError(msg) ? (app as IntegrationKey) : undefined;
        setNotice(
            oauthResult === 'ok'
                ? { kind: 'ok', text: __('¡Listo! La app quedó conectada y ya la puedes usar en tus automatizaciones.') }
                : googleApp
                  ? {
                        kind: 'err',
                        google: googleApp,
                        text: __('Google no dejó terminar la conexión: el administrador de Google Workspace de tu empresa bloquea las apps de terceros que no revisó. Mándale el mensaje para que la marque como de confianza; después vuelve a tocar «Conectar».'),
                    }
                : consent
                  ? {
                        kind: 'err',
                        consent,
                        text: __('Microsoft no dejó terminar la conexión: tu empresa pide que un administrador de Microsoft 365 apruebe la app antes de que cada persona la conecte. Crea el enlace para tu administrador; cuando lo apruebe, vuelve a tocar «Conectar».'),
                    }
                  : { kind: 'err', text: msg || __('No se pudo conectar la app.') },
        );
        const next = new URLSearchParams(params);
        next.delete('oauth');
        next.delete('msg');
        next.delete('app');
        setParams(next, { replace: true });
        void qc.invalidateQueries({ queryKey: ['connections', tenantId] });
        // Sólo importa el cambio de resultado: las demás dependencias son
        // estables y re-correr esto pisaría el aviso recién mostrado.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [oauthResult]);

    const authorize = useMutation({
        mutationFn: ({ def, connection }: { def: IntegrationDef; connection: Connection | null }) =>
            api.integrationAuthorize(def.key, {
                visibility: overview.data?.can_connect_workspace ? 'workspace' : 'private',
                connection_id: connection?.id ?? null,
            }),
        // El proveedor abre su pantalla de permisos y vuelve solo a esta página.
        onSuccess: (res) => window.location.assign(res.authorize_url),
        onError: (err) => setNotice({ kind: 'err', text: errText(err) }),
    });

    const remove = useMutation({
        mutationFn: ({ id, force }: { id: number; force: boolean }) => api.connectionDelete(id, force),
        onSuccess: () => {
            setNotice({ kind: 'ok', text: __('La app se desconectó.') });
            void qc.invalidateQueries({ queryKey: ['connections', tenantId] });
            // Una tienda o un sitio desconectado deja sus listas libres: sin candados.
            void qc.invalidateQueries({ queryKey: listsKeys.all });
        },
        onError: (err) => setNotice({ kind: 'err', text: errText(err) }),
    });

    if (loadFailed(list)) {
        const e = list.error;
        // 403 = el rol no arma automatizaciones; el menú de Ajustes ya lo oculta.
        if (e instanceof CloudApiError && e.status === 403) return null;
        return <p className="imcrm-text-sm imcrm-text-destructive">{errText(e)}</p>;
    }

    const rows = list.data ?? [];
    const connected = rows.filter((c) => c.integration_key !== null);
    const customCount = rows.filter((c) => c.integration_key === null).length;
    const info = overview.data;
    const canConnect = (info?.can_connect_workspace ?? false) || (info?.can_connect_private ?? false);

    const start = (def: IntegrationDef, connection: Connection | null): void => {
        setNotice(null);
        if (def.auth.kind === 'oauth') authorize.mutate({ def, connection });
        else if (def.key === 'wordpress') setWpDialog({ connection });
        else setDialog({ def, connection });
    };

    const disconnect = async (c: Connection): Promise<void> => {
        const usage =
            c.usage_count > 0
                ? `${__('La usan')} ${c.usage_count} ${__('acciones de automatización: van a fallar hasta que la conectes de nuevo.')}`
                : __('Puedes volver a conectarla cuando quieras.');
        const ok = await confirm({
            title: __('¿Desconectar esta app?'),
            // Una tienda sincronizada deja de actualizarse, pero lo que se trajo queda.
            description:
                c.integration_key === 'woocommerce'
                    ? `${usage} ${__('Si la tienda se sincroniza, deja de actualizarse; las listas y sus datos quedan en tu empresa.')}`
                    : c.integration_key === 'sqlserver' || c.integration_key === 'google_sheets'
                      ? `${usage} ${__('Sus sincronizaciones se borran y dejan de traer datos; lo que ya se cargó en tus listas queda.')}`
                      : c.integration_key === 'wordpress'
                        ? `${usage} ${__('El sitio deja de sincronizarse; las listas y sus datos quedan en tu empresa y se pueden editar libremente. La app borra su contraseña de aplicación de tu WordPress (si el sitio no responde, bórrala desde tu perfil).')}`
                        : usage,
            confirmLabel: __('Desconectar'),
            destructive: true,
        });
        if (ok) remove.mutate({ id: c.id, force: c.usage_count > 0 });
    };

    return (
        <div className="imcrm-space-y-6" data-testid="imcrm-integrations">
            {/* El título de la sección lo pone la página de Ajustes. */}
            <p className="imcrm-text-sm imcrm-text-muted-foreground">
                {__(
                    'Conecta las apps que usa tu empresa y úsalas en tus automatizaciones: manda un WhatsApp, avisa en Slack, agenda en tu calendario, suma filas a una planilla o trae datos de tu base SQL Server.',
                )}
            </p>

            {notice && (
                <p
                    className={
                        notice.kind === 'ok'
                            ? 'imcrm-rounded-md imcrm-border imcrm-border-success/25 imcrm-bg-success/10 imcrm-px-3 imcrm-py-2 imcrm-text-sm imcrm-text-success'
                            : 'imcrm-rounded-md imcrm-border imcrm-border-destructive/25 imcrm-bg-destructive/10 imcrm-px-3 imcrm-py-2 imcrm-text-sm imcrm-text-destructive'
                    }
                    data-testid="imcrm-integrations-notice"
                >
                    {notice.text}
                    {notice.consent && (
                        <span className="imcrm-mt-2 imcrm-block">
                            <Button
                                size="sm"
                                variant="outline"
                                className="imcrm-gap-1.5"
                                onClick={() => setAdminConsent(notice.consent ?? null)}
                                data-testid="imcrm-integrations-consent-open"
                            >
                                <ShieldCheck className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Crear el enlace para mi administrador')}
                            </Button>
                        </span>
                    )}
                    {notice.google && (
                        <span className="imcrm-mt-2 imcrm-block">
                            <Button
                                size="sm"
                                variant="outline"
                                className="imcrm-gap-1.5"
                                onClick={() => setGoogleAdmin(notice.google ?? null)}
                                data-testid="imcrm-integrations-google-admin-open"
                            >
                                <ShieldCheck className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Ver el mensaje para mi administrador')}
                            </Button>
                        </span>
                    )}
                </p>
            )}

            {info && !canConnect && (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Las apps las conecta el administrador de la empresa. Las que ya estén conectadas las puedes usar en tus automatizaciones.')}
                </p>
            )}

            {connected.length > 0 && (
                <section className="imcrm-space-y-2">
                    <h2 className="imcrm-text-sm imcrm-font-semibold">{__('Conectadas')}</h2>
                    <ul className="imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card">
                        {connected.map((c) => (
                            <ConnectedRow
                                key={c.id}
                                connection={c}
                                swapMode={swapModeFor(c, connected)}
                                onSwap={(mode) => setSwap(mode === 'into' ? { target: c, from: null } : { target: null, from: c })}
                                retiring={c.integration_key !== null && info?.catalog?.[c.integration_key]?.stage === 'retiring'}
                                replacementConnected={(() => {
                                    const rep = c.integration_key ? INTEGRATION_RETIRING[c.integration_key as IntegrationKey]?.replacement : undefined;
                                    return rep !== undefined && connected.some((x) => x.integration_key === rep);
                                })()}
                                onConnectReplacement={() => {
                                    const rep = c.integration_key ? INTEGRATION_RETIRING[c.integration_key as IntegrationKey]?.replacement : undefined;
                                    const def = rep ? integrationDef(rep) : null;
                                    if (def) start(def, null);
                                }}
                                onReconnect={() => {
                                    const def = integrationDef(c.integration_key);
                                    if (def) start(def, c);
                                }}
                                onDisconnect={() => void disconnect(c)}
                                busy={authorize.isPending || remove.isPending}
                            />
                        ))}
                    </ul>
                </section>
            )}

            {swap && (
                <ConnectionSwapDialog
                    open
                    onClose={() => setSwap(null)}
                    connections={connected}
                    target={swap.target}
                    from={swap.from}
                />
            )}

            <section className="imcrm-space-y-2">
                <h2 className="imcrm-text-sm imcrm-font-semibold">{__('Apps')}</h2>
                {INTEGRATIONS.some((def) => info?.catalog?.[def.key]?.stage === 'beta') && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Las que dicen «Beta» todavía no se probaron con una cuenta real: pruébalas con un mensaje o un cobro de prueba antes de usarlas con clientes, y avísale a soporte si algo no funciona.')}
                    </p>
                )}
                <div className="imcrm-grid imcrm-gap-3 sm:imcrm-grid-cols-2 xl:imcrm-grid-cols-3">
                    {INTEGRATIONS.map((def) => (
                        <AppTile
                            key={def.key}
                            def={def}
                            info={info ?? null}
                            connectedCount={connected.filter((c) => c.integration_key === def.key).length}
                            policy={info?.catalog?.[def.key] ?? null}
                            canConnect={canConnect}
                            planOff={offModules.includes(moduleForIntegration(def.key))}
                            busy={authorize.isPending && authorize.variables?.def.key === def.key}
                            onConnect={() => start(def, null)}
                            onAdminConsent={
                                def.key === 'outlook' || def.key === 'teams'
                                    ? () => setAdminConsent(def.key as MsApp)
                                    : isGoogleApp(def.key)
                                      ? () => setGoogleAdmin(def.key)
                                      : undefined
                            }
                            adminConsentLabel={isGoogleApp(def.key) ? __('¿Tu empresa usa Google Workspace y bloquea la app?') : undefined}
                        />
                    ))}
                </div>
            </section>

            <section className="imcrm-rounded-lg imcrm-border imcrm-border-border">
                <button
                    type="button"
                    onClick={() => setAdvanced((v) => !v)}
                    className="imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-px-4 imcrm-py-3 imcrm-text-left"
                    aria-expanded={advanced}
                    data-testid="imcrm-integrations-advanced"
                >
                    {advanced ? (
                        <ChevronDown className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                    ) : (
                        <ChevronRight className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                    )}
                    <span className="imcrm-flex-1">
                        <span className="imcrm-block imcrm-text-sm imcrm-font-medium">
                            {__('Avanzado: API personalizada')}
                            {customCount > 0 && (
                                <span className="imcrm-ml-2 imcrm-text-xs imcrm-font-normal imcrm-text-muted-foreground">
                                    {customCount === 1 ? __('1 conexión') : `${customCount} ${__('conexiones')}`}
                                </span>
                            )}
                        </span>
                        <span className="imcrm-block imcrm-text-xs imcrm-text-muted-foreground">
                            {__('Para conectar un servicio que no está en la lista con su URL y su clave. Pensado para quien sabe de APIs.')}
                        </span>
                    </span>
                </button>
                {advanced && (
                    <div className="imcrm-border-t imcrm-border-border imcrm-p-4">
                        {offModules.includes('integrations') ? <PlanModuleNotice module="integrations" compact /> : <ConnectorsPanel />}
                    </div>
                )}
            </section>

            {wpDialog && (
                <WordpressConnectDialog
                    connection={wpDialog.connection}
                    visibility={info?.can_connect_workspace ? 'workspace' : 'private'}
                    onClose={() => setWpDialog(null)}
                    onDone={(text) => {
                        setWpDialog(null);
                        setNotice({ kind: 'ok', text });
                        void qc.invalidateQueries({ queryKey: ['connections', tenantId] });
                    }}
                />
            )}

            {adminConsent && (
                <MsAdminConsentDialog
                    target={{ kind: 'integration', key: adminConsent }}
                    open
                    onClose={() => setAdminConsent(null)}
                    onConnect={
                        canConnect
                            ? () => {
                                  const def = integrationDef(adminConsent);
                                  setAdminConsent(null);
                                  if (def) start(def, null);
                              }
                            : undefined
                    }
                />
            )}

            {googleAdmin && (
                <GoogleWorkspaceAdminDialog
                    target={{ kind: 'integration', key: googleAdmin, name: integrationDef(googleAdmin)?.name ?? 'Google' }}
                    open
                    onClose={() => setGoogleAdmin(null)}
                    onConnect={
                        canConnect
                            ? () => {
                                  const def = integrationDef(googleAdmin);
                                  setGoogleAdmin(null);
                                  if (def) start(def, null);
                              }
                            : undefined
                    }
                />
            )}

            {dialog && (
                <IntegrationKeyDialog
                    def={dialog.def}
                    connection={dialog.connection}
                    visibility={info?.can_connect_workspace ? 'workspace' : 'private'}
                    onClose={() => setDialog(null)}
                    onDone={(text) => {
                        setDialog(null);
                        setNotice({ kind: 'ok', text });
                        void qc.invalidateQueries({ queryKey: ['connections', tenantId] });
                    }}
                />
            )}
        </div>
    );
}

function AppTile({
    def,
    info,
    connectedCount,
    canConnect,
    busy,
    onConnect,
    onAdminConsent,
    adminConsentLabel,
    planOff = false,
    policy,
}: {
    def: IntegrationDef;
    info: IntegrationsOverview | null;
    connectedCount: number;
    /** v0.1.438 — beta / en retiro y si el operador la ofrece. */
    policy: IntegrationPolicy | null;
    canConnect: boolean;
    busy: boolean;
    onConnect: () => void;
    /** v0.1.363 — apps de Microsoft: enlace de aprobación para el administrador de TI (v0.1.384: y Google Workspace). */
    onAdminConsent?: () => void;
    adminConsentLabel?: string;
    /** v0.1.338 (ADR-S87) — el plan no incluye esta app. */
    planOff?: boolean;
}): JSX.Element | null {
    const provider = def.auth.kind === 'oauth' ? def.auth.provider : null;
    const available = provider === null || info?.providers[provider]?.configured === true;
    // Una app cuyo proveedor el operador no configuró no se le muestra a la
    // empresa: un botón que no puede funcionar es peor que no tenerlo. El
    // operador sí la ve, con el atajo a configurarla.
    if (!available && !info?.is_platform_admin) return null;
    // v0.1.438 — una app que el operador ocultó no se ofrece (las conexiones que
    // ya existen siguen en «Conectadas»). El operador la ve, marcada.
    const hidden = policy?.hidden === true;
    if (hidden && !info?.is_platform_admin) return null;
    const stage = policy?.stage ?? 'stable';
    const replacement = stage === 'retiring' ? INTEGRATION_RETIRING[def.key]?.replacement : undefined;
    const replacementName = replacement ? integrationDef(replacement)?.name : undefined;

    return (
        <div
            className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4"
            data-testid="imcrm-integration-tile"
            data-integration={def.key}
        >
            <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                <IntegrationLogo integrationKey={def.key} size={40} />
                <div className="imcrm-min-w-0 imcrm-flex-1">
                    <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-font-medium">
                        {def.name}
                        {connectedCount > 0 && (
                            <Badge variant="success" className="imcrm-text-[10px]">
                                {__('Conectada')}
                            </Badge>
                        )}
                        {stage === 'beta' && (
                            <Badge
                                variant="warning"
                                className="imcrm-text-[10px]"
                                title={__('Todavía no se probó con una cuenta real del proveedor: puede fallar.')}
                                data-testid="imcrm-integration-beta"
                            >
                                {__('Beta')}
                            </Badge>
                        )}
                        {stage === 'retiring' && (
                            <Badge variant="secondary" className="imcrm-text-[10px]" data-testid="imcrm-integration-retiring">
                                {__('Versión anterior')}
                            </Badge>
                        )}
                    </p>
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__(INTEGRATION_CATEGORY_LABEL[def.category])}
                    </p>
                </div>
            </div>
            <p className="imcrm-flex-1 imcrm-text-sm imcrm-text-muted-foreground">{def.tagline}</p>
            {stage === 'retiring' && replacementName && (
                <p className="imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]">
                    {__('Se retira: conecta')} {replacementName} {__('en su lugar.')}
                </p>
            )}
            {hidden && (
                <p className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-integration-hidden">
                    <EyeOff className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Oculta para las empresas (sólo la ves tú, como operador).')}
                </p>
            )}
            {planOff ? (
                <p className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-text-muted-foreground" data-testid="imcrm-integration-plan-off">
                    <Lock className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Tu plan no la incluye')}
                </p>
            ) : available ? (
                <Button
                    size="sm"
                    variant={connectedCount > 0 ? 'outline' : 'default'}
                    disabled={!canConnect || busy}
                    onClick={onConnect}
                    data-testid="imcrm-integration-connect"
                >
                    {busy
                        ? __('Abriendo…')
                        : connectedCount > 0
                          ? __('Conectar otra cuenta')
                          : __('Conectar')}
                </Button>
            ) : (
                <Button size="sm" variant="outline" asChild>
                    <Link to="/platform?tab=integraciones" data-testid="imcrm-integration-configure">
                        <Settings2 className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Configurar en Plataforma')}
                    </Link>
                </Button>
            )}
            {available && !planOff && onAdminConsent && (
                <button
                    type="button"
                    onClick={onAdminConsent}
                    className="imcrm-flex imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-rounded imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-text-foreground hover:imcrm-underline focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                    data-testid="imcrm-integration-admin-consent"
                >
                    <ShieldCheck className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {adminConsentLabel ?? __('¿Tu empresa pide aprobación del administrador?')}
                </button>
            )}
        </div>
    );
}

/**
 * v0.1.400 — Qué botón de reemplazo lleva una conexión: «Reemplazar en
 * automatizaciones» (traer acciones de otras conexiones o las llamadas
 * directas a la API de WAS) o «Pasar a otra conexión» (llevar las suyas a
 * otra). Whats es siempre destino: es a donde se pasa lo de WAS.
 */
function swapModeFor(c: Connection, all: Connection[]): 'into' | 'from' | null {
    if (c.purpose === 'agenda' || !c.integration_key) return null;
    const targets = swapTargetsFor(c, all);
    if (c.integration_key === 'whatsapp_web') return 'into';
    if (c.usage_count > 0 && targets.length > 0) return 'from';
    if (c.integration_key === 'whatsapp' || targets.length > 0) return 'into';
    return null;
}

function ConnectedRow({
    connection: c,
    swapMode,
    onSwap,
    onReconnect,
    onDisconnect,
    busy,
    retiring = false,
    replacementConnected = false,
    onConnectReplacement,
}: {
    connection: Connection;
    swapMode: 'into' | 'from' | null;
    onSwap: (mode: 'into' | 'from') => void;
    onReconnect: () => void;
    onDisconnect: () => void;
    busy: boolean;
    /** v0.1.438 — la app se retira: se avisa y se lleva al reemplazo. */
    retiring?: boolean;
    replacementConnected?: boolean;
    onConnectReplacement?: () => void;
}): JSX.Element {
    const def = integrationDef(c.integration_key);
    // v0.1.333 — un sitio WordPress cuya contraseña de aplicación se revocó
    // lo sabe la sincronización (marca la conexión al fallar).
    const siteRejected = c.integration_key === 'wordpress' && c.last_check_ok === false;
    const broken =
        c.secret_state === 'unreadable' ||
        siteRejected ||
        (c.oauth_status !== null && (!c.oauth_status.connected || c.oauth_status.last_error !== null));
    const isOAuth = def?.auth.kind === 'oauth';
    // v0.1.366 — una conexión de antes no tiene los permisos que la app sumó
    // después (el calendario de Teams): lo de antes sigue andando, lo nuevo
    // pide reconectar.
    const lacking =
        def && !broken && c.purpose !== 'agenda' && c.oauth_status?.connected
            ? integrationMissingScopes(def, c.oauth_status.granted_scopes ?? '')
            : [];
    return (
        <li
            className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-3 imcrm-px-4 imcrm-py-3"
            data-testid="imcrm-integration-connected"
            data-integration={c.integration_key ?? ''}
            data-connection-id={c.id}
        >
            <IntegrationLogo integrationKey={c.integration_key} size={32} />
            {/* v0.1.252 — base de 12rem: en el celular los botones bajan a su
                propia línea en vez de aplastar el texto hasta 4 renglones. */}
            <div className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-48">
                <p className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-font-medium">
                    <ConnectionName connection={c} appName={def?.name ?? null} />
                    {c.visibility === 'private' && (
                        <Badge variant="outline" className="imcrm-gap-1 imcrm-text-[10px]">
                            <Lock className="imcrm-h-3 imcrm-w-3" />
                            {__('Solo tú')}
                        </Badge>
                    )}
                    {broken ? (
                        <Badge variant="destructive" className="imcrm-text-[10px]">
                            {__('Hay que volver a conectarla')}
                        </Badge>
                    ) : (
                        <Badge variant="success" className="imcrm-text-[10px]">
                            {__('Conectada')}
                        </Badge>
                    )}
                </p>
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {c.purpose === 'agenda'
                        ? __('Es tu calendario para la agenda de citas: se maneja en Ajustes → Cuenta → Mi calendario.')
                        : c.usage_count === 0
                        ? __('Todavía no la usa ninguna automatización.')
                        : c.usage_count === 1
                          ? __('La usa 1 acción de automatización.')
                          : `${__('La usan')} ${c.usage_count} ${__('acciones de automatización.')}`}
                </p>
                {c.oauth_status?.last_error && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-destructive">{c.oauth_status.last_error}</p>
                )}
                {lacking.length > 0 && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-warning" data-testid="imcrm-integration-missing-scopes">
                        {c.integration_key === 'teams'
                            ? __('Para crear reuniones de Teams, toca «Reconectar» y acepta el permiso del calendario. Los mensajes siguen funcionando.')
                            : __('Le falta un permiso nuevo: toca «Reconectar» para usar todas sus acciones.')}
                    </p>
                )}
                {siteRejected && c.last_check_error && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-destructive" data-testid="imcrm-site-rejected">{c.last_check_error}</p>
                )}
                {c.secret_state === 'unreadable' && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-text-destructive">
                        {__('La clave guardada ya no se puede leer: vuelve a cargarla.')}
                    </p>
                )}
                {retiring && (
                    <p className="imcrm-mt-1 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-rounded-md imcrm-border imcrm-border-warning/30 imcrm-bg-warning/10 imcrm-px-2 imcrm-py-1 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]" data-testid="imcrm-integration-retiring-note">
                        <span>
                            {replacementConnected
                                ? __('Esta versión se retira. Pasa tus automatizaciones a la nueva con «Pasar a otra conexión»: se cambian todas de una vez.')
                                : __('Esta versión se retira. Conecta la nueva y después pasa tus automatizaciones con un clic.')}
                        </span>
                        {!replacementConnected && onConnectReplacement && c.can_edit && (
                            <button
                                type="button"
                                onClick={onConnectReplacement}
                                className="imcrm-font-medium imcrm-underline hover:imcrm-no-underline"
                                data-testid="imcrm-integration-connect-replacement"
                            >
                                {__('Conectar la nueva')}
                            </button>
                        )}
                    </p>
                )}
            </div>
            {c.purpose === 'agenda' && (
                <Button size="sm" variant="outline" asChild>
                    <Link to="/settings?s=calendario" data-testid="imcrm-agenda-calendar-open">
                        <CalendarDays className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Mi calendario')}
                    </Link>
                </Button>
            )}
            {c.integration_key === 'woocommerce' && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/stores/${c.id}`} data-testid="imcrm-store-sync-open">
                        <RefreshCw className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Sincronizar tienda')}
                    </Link>
                </Button>
            )}
            {c.integration_key === 'wordpress' && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/sites/${c.id}`} data-testid="imcrm-site-sync-open" data-tour="site-sync-open">
                        <Globe className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Sincronizar sitio')}
                    </Link>
                </Button>
            )}
            {(c.integration_key === 'mercadopago' || c.integration_key === 'wompi' || c.integration_key === 'paypal') && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/collections/${c.id}`} data-testid="imcrm-collections-open">
                        <Wallet className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Cobros')}
                    </Link>
                </Button>
            )}
            {(c.integration_key === 's3' || c.integration_key === 'google_drive') && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to="/settings?s=almacenamiento" data-testid="imcrm-storage-open">
                        <HardDrive className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Almacenamiento')}
                    </Link>
                </Button>
            )}
            {(c.integration_key === 'whatsapp_cloud' || c.integration_key === 'whatsapp_web') && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/whatsapp/${c.id}`} data-testid="imcrm-whatsapp-open">
                        <MessageCircle className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Configurar WhatsApp')}
                    </Link>
                </Button>
            )}
            {c.integration_key !== null && isSmsProvider(c.integration_key) && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/sms/${c.id}`} data-testid="imcrm-sms-open" data-tour="integrations-sms-open">
                        <MessageSquareText className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('SMS')}
                    </Link>
                </Button>
            )}
            {c.integration_key === 'sqlserver' && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/sql/${c.id}`} data-testid="imcrm-sql-sync-open">
                        <RefreshCw className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Sincronizaciones')}
                    </Link>
                </Button>
            )}
            {c.integration_key === 'google_sheets' && c.can_edit && (
                <Button size="sm" variant="outline" asChild>
                    <Link to={`/settings/sheets/${c.id}`} data-testid="imcrm-sheet-sync-open" data-tour="integrations-sheets-open">
                        <RefreshCw className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Sincronizar con una lista')}
                    </Link>
                </Button>
            )}
            {swapMode && (
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onSwap(swapMode)}
                    data-testid={swapMode === 'into' ? 'imcrm-integration-swap-into' : 'imcrm-integration-swap-from'}
                    data-tour="integrations-swap"
                >
                    <ArrowRightLeft className="imcrm-h-3.5 imcrm-w-3.5" />
                    {swapMode === 'into' ? __('Reemplazar en automatizaciones') : __('Pasar a otra conexión')}
                </Button>
            )}
            {c.can_edit && (
                <div className="imcrm-flex imcrm-gap-1 max-sm:imcrm-ml-auto">
                    <Button size="sm" variant="ghost" disabled={busy} onClick={onReconnect} data-testid="imcrm-integration-reconnect">
                        {isOAuth || c.integration_key === 'wordpress' ? __('Reconectar') : __('Actualizar clave')}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={onDisconnect} data-testid="imcrm-integration-disconnect">
                        {__('Desconectar')}
                    </Button>
                </div>
            )}
        </li>
    );
}

/**
 * v0.1.390 — El nombre de una app conectada, que se puede cambiar ahí mismo
 * («WhatsApp ventas», «Gmail de facturación»): con varias cuentas de la misma
 * app es lo que dice cuál es cuál, aquí y al elegirla en una automatización.
 * Sin nombre propio se ve el de la app y la cuenta, como siempre.
 */
function ConnectionName({ connection: c, appName }: { connection: Connection; appName: string | null }): JSX.Element {
    const qc = useQueryClient();
    const tenantId = useSession((s) => s.activeTenantId);
    const custom = c.custom_name === true;
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const [error, setError] = useState<string | null>(null);
    const save = useMutation({
        mutationFn: (input: { name: string } | { reset_name: true }) => api.connectionUpdate(c.id, input),
        onSuccess: () => {
            setEditing(false);
            setError(null);
            void qc.invalidateQueries({ queryKey: ['connections', tenantId] });
            void qc.invalidateQueries({ queryKey: automationsKeys.actions });
        },
        onError: (err) => setError(errText(err)),
    });
    const primary = custom ? c.name : (appName ?? c.name);
    const secondary = custom ? [appName, c.account_label].filter(Boolean).join(' · ') : c.account_label;

    if (editing) {
        const submit = (): void => {
            const name = draft.trim();
            if (name === '' || name === c.name) {
                setEditing(false);
                return;
            }
            save.mutate({ name });
        };
        return (
            <span className="imcrm-flex imcrm-w-full imcrm-flex-col imcrm-gap-1 sm:imcrm-w-auto">
                <span className="imcrm-flex imcrm-items-center imcrm-gap-1">
                    <Input
                        autoFocus
                        value={draft}
                        maxLength={120}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                submit();
                            } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditing(false);
                                setError(null);
                            }
                        }}
                        aria-label={__('Nombre de la conexión')}
                        className="imcrm-h-8 imcrm-w-full imcrm-text-sm sm:imcrm-w-64"
                        data-testid="imcrm-integration-name-input"
                    />
                    <Button size="icon" variant="ghost" className="imcrm-h-8 imcrm-w-8" disabled={save.isPending} onClick={submit} aria-label={__('Guardar el nombre')} data-testid="imcrm-integration-name-save">
                        <Check className="imcrm-h-4 imcrm-w-4" />
                    </Button>
                    <Button
                        size="icon"
                        variant="ghost"
                        className="imcrm-h-8 imcrm-w-8"
                        onClick={() => {
                            setEditing(false);
                            setError(null);
                        }}
                        aria-label={__('Cancelar')}
                    >
                        <X className="imcrm-h-4 imcrm-w-4" />
                    </Button>
                </span>
                {custom && (
                    <button
                        type="button"
                        className="imcrm-self-start imcrm-text-xs imcrm-font-normal imcrm-text-primary hover:imcrm-underline"
                        disabled={save.isPending}
                        onClick={() => save.mutate({ reset_name: true })}
                        data-testid="imcrm-integration-name-reset"
                    >
                        {__('Volver al nombre automático')}
                    </button>
                )}
                {error && <span className="imcrm-text-xs imcrm-font-normal imcrm-text-destructive">{error}</span>}
            </span>
        );
    }
    return (
        <>
            <span data-testid="imcrm-integration-name">{primary}</span>
            {secondary && <span className="imcrm-font-normal imcrm-text-muted-foreground">{secondary}</span>}
            {c.can_edit && (
                <button
                    type="button"
                    className="imcrm-inline-flex imcrm-h-6 imcrm-w-6 imcrm-items-center imcrm-justify-center imcrm-rounded imcrm-text-muted-foreground hover:imcrm-bg-muted hover:imcrm-text-foreground"
                    onClick={() => {
                        setDraft(c.name);
                        setEditing(true);
                    }}
                    title={__('Cambiar el nombre')}
                    aria-label={__('Cambiar el nombre')}
                    data-testid="imcrm-integration-rename"
                >
                    <Pencil className="imcrm-h-3.5 imcrm-w-3.5" />
                </button>
            )}
        </>
    );
}

/** Las apps de Microsoft 365 que pueden necesitar la aprobación del administrador. */
type MsApp = 'outlook' | 'teams';

/** v0.1.384 — las apps que se conectan con la cuenta de Google. */
function isGoogleApp(key: string): boolean {
    const def = integrationDef(key);
    return def?.auth.kind === 'oauth' && def.auth.provider === 'google';
}

function errText(err: unknown): string {
    if (err instanceof CloudApiError) return err.message;
    return err instanceof Error ? err.message : String(err);
}
