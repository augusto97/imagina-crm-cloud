import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HashRouter } from 'react-router';
import { Loader2 } from 'lucide-react';

import { activeMembership, api as cloudApi, useSession } from '@/cloud/session';
import { hydrateAdminBoot } from '@/cloud/adminBoot';
import { useBranding, useFormatPending } from '@/hooks/useBranding';
import { useThemeAccount } from '@/hooks/useThemeAccount';
import { lazyWithReload } from '@/lib/lazyWithReload';
import { LoginPage } from '@/cloud/pages/LoginPage';
import { Button } from '@/components/ui/button';
import { BootSplashDone } from '@/components/BootSplashDone';
import { ServerUnavailable } from '@/components/ServerUnavailable';
import { bootSplashVisible } from '@/lib/bootSplash';
import { isUnavailableError, SESSION_QUERY_RETRY } from '@/lib/cloud/transientRetry';

/**
 * v0.1.256 — La app (shell, listas, registros, realtime) se carga DESPUÉS del
 * gate: el login, el reset de contraseña y la verificación de email ya no
 * bajan todo el código de la app para mostrar un formulario. El chunk se pide
 * apenas carga este módulo (en paralelo con `/auth/me`), así quien ya tiene
 * sesión no espera un viaje extra y quien está en el login lo tiene listo
 * cuando entra.
 */
const loadApp = () => import('@/App').then((m) => ({ default: m.App }));
const App = lazyWithReload(loadApp);
void loadApp().catch(() => undefined);

// v0.1.525 — dos pantallas que casi nadie ve: fuera del arranque.
const SuperadminWorkspaceSetup = lazyWithReload(() =>
    import('@/cloud/components/SuperadminWorkspaceSetup').then((m) => ({ default: m.SuperadminWorkspaceSetup })),
);
const LockedWorkspaceScreen = lazyWithReload(() =>
    import('@/cloud/components/LockedWorkspaceScreen').then((m) => ({ default: m.LockedWorkspaceScreen })),
);
// v0.1.525 — la vigilancia de la sesión y la conexión («Vuelve a entrar», «Sin
// conexión»). Aparte y sin exigirla: si no baja, la app funciona igual.
const AppSafety = lazy(() => import('@/cloud/AppSafety').catch(() => ({ default: () => null })));

/**
 * Gate de sesión de Imagina Base que monta la UI REAL del admin
 * (`app/App` — el fork pulido del plugin) contra el backend NestJS.
 *
 * Flujo: `GET /auth/me` (sesión en cookie httpOnly). Sin sesión → login. Con
 * sesión → hidrata el store + el `boot` del admin (restRoot `/api/v1`, tenant
 * activo, capabilities por rol) y recién ahí renderiza `<App/>` con HashRouter
 * (`#/lists/...`), igual que Imagina CRM original.
 */
function LoadingScreen(): JSX.Element | null {
    // v0.1.327 — mientras la pantalla de arranque del HTML siga a la vista, ella
    // es la que se ve (sin un segundo "cargando" distinto debajo). Después (al
    // cambiar de empresa, por ejemplo) queda la ruedita discreta.
    if (bootSplashVisible()) return null;
    return (
        <div className="imcrm-flex imcrm-h-screen imcrm-items-center imcrm-justify-center imcrm-text-muted-foreground">
            <Loader2 className="imcrm-h-5 imcrm-w-5 imcrm-animate-spin" />
        </div>
    );
}

/**
 * v0.1.227 — Cuenta sin ninguna empresa de equipo (la sacaron, borraron su
 * empresa, o sólo tiene acceso de PORTAL — que ya no cuenta como workspace).
 * Antes quedaba una ruedita girando para siempre.
 */
function NoWorkspaceScreen({
    email,
    name,
    superadmin,
    needsReauth,
    onJoined,
}: {
    email: string;
    name: string;
    superadmin: boolean;
    needsReauth: boolean;
    onJoined: () => void;
}): JSX.Element {
    const [busy, setBusy] = useState(false);
    return (
        <div className="imcrm-flex imcrm-min-h-screen imcrm-items-center imcrm-justify-center imcrm-bg-canvas imcrm-p-4">
            <div
                className={`imcrm-w-full ${superadmin ? 'imcrm-max-w-md' : 'imcrm-max-w-sm'} imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-6 imcrm-text-sm imcrm-shadow-sm`}
            >
                <h1 className="imcrm-text-base imcrm-font-semibold">Tu cuenta no tiene ninguna empresa</h1>
                <p className="imcrm-mt-2 imcrm-text-muted-foreground">
                    Entraste como <strong className="imcrm-text-foreground">{email}</strong>, pero esta cuenta no es
                    miembro del equipo de ninguna empresa.{superadmin ? '' : ' Pídele a un administrador que te invite.'}
                </p>
                {superadmin ? (
                    <Suspense fallback={<Loader2 className="imcrm-mt-4 imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}>
                        <SuperadminWorkspaceSetup email={email} name={name} needsReauth={needsReauth} onDone={onJoined} />
                    </Suspense>
                ) : (
                    <p className="imcrm-mt-2 imcrm-text-muted-foreground">
                        Si eres cliente de una empresa, entra por su{' '}
                        <a className="imcrm-text-primary hover:imcrm-underline" href="/portal">
                            portal de clientes
                        </a>
                        .
                    </p>
                )}
                <Button
                    className="imcrm-mt-4 imcrm-w-full"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                        setBusy(true);
                        void cloudApi.logout().finally(() => window.location.reload());
                    }}
                >
                    Cerrar sesión
                </Button>
            </div>
        </div>
    );
}

export function AdminCloudApp(): JSX.Element {
    const signedIn = useSession((s) => s.user !== null);
    return (
        <>
            <SessionGate />
            {signedIn && (
                <Suspense fallback={null}>
                    <AppSafety />
                </Suspense>
            )}
        </>
    );
}

function SessionGate(): JSX.Element {
    const user = useSession((s) => s.user);
    const ready = useSession((s) => s.ready);
    const activeTenantId = useSession((s) => s.activeTenantId);
    const membershipCount = useSession((s) => s.memberships.length);
    const isSuperadmin = useSession((s) => s.isSuperadmin);
    const platformReauth = useSession((s) => s.platformReauth);
    const setSession = useSession((s) => s.setSession);
    const markReady = useSession((s) => s.markReady);
    const [booted, setBooted] = useState(false);

    // Branding white-label del tenant: aplica `primary_color` a los tokens del
    // tema (una sola vez aquí; el Sidebar lee del mismo query cache).
    useBranding();
    useThemeAccount(user);
    const formatPending = useFormatPending();

    const me = useQuery({ queryKey: ['me'], queryFn: () => cloudApi.me(), ...SESSION_QUERY_RETRY });
    // El servidor no respondió (se está actualizando, se cortó internet): no
    // se sabe si hay sesión, así que no se muestra el login.
    const unavailable = me.isError && isUnavailableError(me.error);

    useEffect(() => {
        if (me.isSuccess) {
            setSession(me.data);
            markReady();
        }
        if (me.isError && !unavailable) {
            markReady();
        }
    }, [me.isSuccess, me.isError, unavailable, me.data, setSession, markReady]);

    // Hidratar el boot del admin cuando hay usuario + workspace activo. Se
    // re-ejecuta al cambiar de workspace (switcher) para reapuntar el tenant,
    // y cuando la sesión vuelve con otras capacidades (C2 — un rol propio que
    // cambió llega por realtime): `capsVersion` re-dibuja la app, que lee las
    // capacidades del boot (no son estado de React).
    const memberships = useSession((s) => s.memberships);
    const [, setCapsVersion] = useState(0);
    useEffect(() => {
        if (user && activeTenantId !== null) {
            hydrateAdminBoot(user, activeMembership());
            setBooted(true);
            setCapsVersion((v) => v + 1);
        } else {
            setBooted(false);
        }
    }, [user, activeTenantId, memberships]);

    if (unavailable && !user) {
        return <ServerUnavailable retrying={me.isFetching} onRetry={() => void me.refetch()} />;
    }
    if (!ready) return <LoadingScreen />;
    if (!user) {
        return (
            <>
                <LoginPage />
                <BootSplashDone shell={false} />
            </>
        );
    }
    if (membershipCount === 0) {
        return (
            <>
            <BootSplashDone />
            <NoWorkspaceScreen
                email={user.email}
                name={user.name}
                // Un superadmin con sesión vieja (sin contraseña) llega con
                // `is_superadmin` en false y `platform_reauth` en true.
                superadmin={isSuperadmin || platformReauth}
                needsReauth={platformReauth}
                onJoined={() => void me.refetch()}
            />
            </>
        );
    }
    if (!booted || formatPending) return <LoadingScreen />;

    // v0.1.338 (ADR-S87) — empresa PAUSADA (prueba terminada o plan vencido):
    // en vez de la app, elegir un plan, pagar y descargar los datos.
    const active = memberships.find((m) => m.tenant_id === activeTenantId) ?? null;
    if (active?.access?.state === 'locked') {
        return (
            <Suspense fallback={<LoadingScreen />}>
                <BootSplashDone />
                <LockedWorkspaceScreen key={active.tenant_id} membership={active} />
            </Suspense>
        );
    }

    // v0.1.286 — `key` por empresa: al cambiar de workspace se remonta TODO el
    // árbol de la app (shell, páginas, realtime), así nada queda con estado o
    // suscripciones de la empresa anterior (ver `switchWorkspace`).
    return (
        <HashRouter key={activeTenantId ?? 0}>
            <Suspense fallback={<LoadingScreen />}>
                <App />
                <BootSplashDone shell />
            </Suspense>
        </HashRouter>
    );
}
