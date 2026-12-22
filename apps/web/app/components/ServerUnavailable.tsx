import { CloudOff, Loader2 } from 'lucide-react';

import { BootSplashDone } from '@/components/BootSplashDone';
import { Button } from '@/components/ui/button';
import { __ } from '@/lib/i18n';

/**
 * El servidor no respondió al abrir la app (se está actualizando, se cortó
 * internet). NO es «no iniciaste sesión»: antes se mostraba el login y la
 * persona creía que la habían sacado. Se reintenta solo cada pocos segundos.
 */
export function ServerUnavailable({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }): JSX.Element {
    return (
        <main className="imcrm-flex imcrm-min-h-screen imcrm-items-center imcrm-justify-center imcrm-bg-canvas imcrm-p-4" data-testid="server-unavailable">
            <BootSplashDone />
            <div role="status" className="imcrm-flex imcrm-w-full imcrm-max-w-sm imcrm-flex-col imcrm-items-center imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-6 imcrm-text-center imcrm-shadow-imcrm-sm">
                <span className="imcrm-flex imcrm-h-11 imcrm-w-11 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted imcrm-text-muted-foreground">
                    <CloudOff className="imcrm-h-5 imcrm-w-5" aria-hidden />
                </span>
                <h1 className="imcrm-text-base imcrm-font-semibold">{__('No pudimos conectar con el servidor')}</h1>
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Puede que se esté actualizando o que se haya cortado tu internet. No hace falta que vuelvas a entrar: lo intentamos solos cada pocos segundos.')}
                </p>
                <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
                    {retrying && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" aria-hidden />}
                    {__('Reintentar ahora')}
                </Button>
            </div>
        </main>
    );
}
