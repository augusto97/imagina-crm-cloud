import '@/lib/zodSetup';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';

import { AdminCloudApp } from '@/cloud/AdminCloudApp';
import { initDomainBoot } from '@/cloud/domainBoot';
import { getOauthRequestId } from '@/cloud/pages/oauthRequestId';
import { isRecoveryPath } from '@/cloud/pages/recoveryPath';
import { getResetToken } from '@/cloud/pages/resetToken';
import { getSignToken } from '@/cloud/pages/signToken';
import { getVerifyToken } from '@/cloud/pages/verifyToken';
import { FilePreviewHost } from '@/components/files/FilePreviewHost';
import { AppErrorBoundary } from '@/components/ErrorBoundary';
import { BootSplashDone } from '@/components/BootSplashDone';
import { hideBootSplash } from '@/lib/bootSplash';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import { ToastProvider } from '@/components/ui/toast';
import { queryClient } from '@/lib/query-client';
import { initTheme } from '@/lib/theme';
import { blockCrossOriginFraming } from '@/lib/frameGuard';
import { captureInstallPrompt } from '@/lib/pwa/install';
import { captureSignupAttribution } from '@/lib/signupAttribution';
import { registerServiceWorker, takeTenantParam } from '@/lib/pwa/serviceWorker';
import { useSession } from '@/cloud/session';
import { installUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { installErrorReporter } from '@/lib/errorReporter';
import { installFocusReturn } from '@/lib/focusReturn';
import '@fontsource-variable/inter';
import '@/styles/globals.css';

// Tema claro/oscuro (v0.1.112): el script inline de index.html ya pintó el
// atributo antes del primer frame; aquí se re-afirma y se engancha el listener
// del SO para el modo "seguir al sistema".
initTheme();

// v0.1.331 — de dónde vino la visita (`utm_*`, `ref`, el sitio anterior):
// se toma al entrar, antes de que la navegación lo pierda, para el alta.
captureSignupAttribution();

// Tras una auto-actualización del servidor, una pestaña abierta sigue siendo
// la app VIEJA y pide sus chunks con hash viejo → 404 ("Failed to fetch
// dynamically imported module"). Vite emite `vite:preloadError` en ese caso:
// recargamos UNA vez (guard en sessionStorage contra loops) para traer el
// bundle nuevo; si la recarga no lo resuelve, dejamos que el error fluya.
window.addEventListener('vite:preloadError', (event) => {
    const KEY = 'imcrm-chunk-reload';
    if (window.sessionStorage.getItem(KEY) === '1') return; // ya recargamos
    window.sessionStorage.setItem(KEY, '1');
    event.preventDefault();
    window.location.reload();
});
window.addEventListener('load', () => {
    // Boot exitoso → rearmamos el guard para el próximo deploy. v0.1.256 —
    // NO en el `load` mismo: si el chunk que falla se pide al arrancar (la app
    // se carga a pedido desde esta versión), `load` dispara en CADA recarga y
    // el guard se rearmaba antes del siguiente fallo → recargas infinitas.
    // Rearmado tras un rato sano, un fallo persistente recarga UNA vez.
    window.setTimeout(() => window.sessionStorage.removeItem('imcrm-chunk-reload'), 15_000);
});


// White-label por dominio (ADR-S17): en paralelo del check de sesión — si el
// Host pertenece a una empresa, su marca se aplica DESDE el login.
initDomainBoot();

// «Cambios sin guardar» ante «Atrás» del navegador: el listener de popstate
// tiene que quedar registrado ANTES que el del router (Chrome los corre en
// orden de registro).
installUnsavedChangesGuard();
installErrorReporter('app');
installFocusReturn();

/**
 * Entry standalone de Imagina Base: monta la UI REAL del admin (fork pulido
 * del plugin) contra el backend NestJS, detrás del gate de sesión. Reemplaza
 * al shell mínimo `cloud/main.tsx`. Un solo `queryClient` (el del admin) para
 * el gate y la app; los providers de toast/confirm envuelven login + app.
 */
// D6 — la página de firma se baja sólo cuando se abre un enlace de firma.
const SignPage = lazy(() => import('@/cloud/pages/SignPage'));
// v0.1.519 — la de recuperar un servidor (ADR-S43), igual: se abre una vez en la
// vida y pesaba en cada inicio de sesión.
const RecoveryPage = lazy(() => import('@/cloud/pages/RecoveryPage').then((m) => ({ default: m.RecoveryPage })));
// v0.1.525 — y las que se abren desde un enlace: nueva contraseña, confirmar el
// correo y autorizar una conexión.
const ResetPasswordPage = lazy(() => import('@/cloud/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => import('@/cloud/pages/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })));
const OauthConsentPage = lazy(() => import('@/cloud/pages/OauthConsentPage').then((m) => ({ default: m.OauthConsentPage })));

const container = document.getElementById('root');
// v0.1.227 — encuadrada por otro sitio (clickjacking) la app no se monta.
const framedByOther = container !== null && blockCrossOriginFraming(container);
if (framedByOther) hideBootSplash();
if (container && !framedByOther) {
    // H1 — app instalable: el aviso de «se puede instalar» llega temprano;
    // el service worker se registra después de la carga. Una notificación que
    // abre una ventana nueva trae `?t=<empresa>`: se arranca en esa empresa.
    captureInstallPrompt();
    void registerServiceWorker();
    const pushTenant = takeTenantParam();
    if (pushTenant !== null) useSession.getState().setActiveTenant(pushTenant);
    const resetToken = getResetToken();
    const verifyToken = getVerifyToken();
    const oauthRequestId = getOauthRequestId();
    const signToken = getSignToken();
    createRoot(container).render(
        <StrictMode>
            {/* Un error al dibujar no deja la ventana en blanco (ni la pantalla
                de arranque puesta para siempre). */}
            <AppErrorBoundary onShown={hideBootSplash}>
            <QueryClientProvider client={queryClient}>
                <ToastProvider>
                    <ConfirmProvider>
                        {signToken ? (
                            <Suspense fallback={null}>
                                <SignPage token={signToken} />
                                <BootSplashDone />
                            </Suspense>
                        ) : isRecoveryPath() ? (
                            <Suspense fallback={null}>
                                <RecoveryPage />
                                <BootSplashDone />
                            </Suspense>
                        ) : resetToken ? (
                            <Suspense fallback={null}>
                                <ResetPasswordPage token={resetToken} />
                                <BootSplashDone />
                            </Suspense>
                        ) : verifyToken ? (
                            <Suspense fallback={null}>
                                <VerifyEmailPage token={verifyToken} />
                                <BootSplashDone />
                            </Suspense>
                        ) : oauthRequestId ? (
                            <Suspense fallback={null}>
                                <OauthConsentPage requestId={oauthRequestId} />
                                <BootSplashDone />
                            </Suspense>
                        ) : (
                            <AdminCloudApp />
                        )}
                        {/* v0.1.291 — visor de adjuntos (se carga a pedido). */}
                        <FilePreviewHost />
                    </ConfirmProvider>
                </ToastProvider>
            </QueryClientProvider>
            </AppErrorBoundary>
        </StrictMode>,
    );
}
