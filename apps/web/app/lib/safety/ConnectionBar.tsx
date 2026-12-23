import { CheckCircle2, CloudOff, Hourglass, LogIn, RefreshCw } from 'lucide-react';

import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useSafety } from './store';

/**
 * v0.1.525 — La barra discreta que dice qué pasa con la conexión. Flota abajo
 * al centro (sobre el menú del celular) y no tapa nada que se pueda tocar:
 * sólo recibe clicks su propio botón.
 */
export function ConnectionBar({ onSignIn }: { onSignIn: () => void }): JSX.Element {
    const { connection, waiting, session } = useSafety();
    const pending =
        waiting === 0 ? '' : waiting === 1 ? __('1 cambio por guardar') : sprintf(/* translators: %d: cantidad de cambios */ __('%d cambios por guardar'), waiting);
    const content =
        session === 'later'
            ? { icon: LogIn, text: __('Tu sesión se cerró: los cambios no se guardan'), tone: 'warn' as const }
            : connection === 'offline'
              ? { icon: CloudOff, text: [__('Sin conexión'), pending].filter(Boolean).join(' · '), tone: 'warn' as const }
              : connection === 'unreachable'
                ? { icon: RefreshCw, text: [__('El servidor no responde: reintentando…'), pending].filter(Boolean).join(' · '), tone: 'warn' as const }
                : connection === 'busy'
                  ? { icon: Hourglass, text: __('Muchos pedidos a la vez: seguimos en unos segundos'), tone: 'warn' as const }
                  : connection === 'recovered'
                    ? { icon: CheckCircle2, text: __('Conexión recuperada'), tone: 'ok' as const }
                    : null;
    const Icon = content?.icon;
    return (
        <div
            role="status"
            aria-live="polite"
            data-testid="connection-bar"
            data-state={session === 'later' ? 'session' : connection}
            className="imcrm-above-tabbar imcrm-pointer-events-none imcrm-fixed imcrm-inset-x-4 imcrm-bottom-4 imcrm-z-[99980] imcrm-flex imcrm-justify-center"
        >
            {content && Icon && (
                <div
                    className={cn(
                        'imcrm-flex imcrm-max-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-full imcrm-border imcrm-bg-card imcrm-py-2 imcrm-pl-3.5 imcrm-pr-4 imcrm-text-sm imcrm-font-medium imcrm-text-foreground imcrm-shadow-lg',
                        content.tone === 'ok' ? 'imcrm-border-success/50' : 'imcrm-border-warning/60',
                    )}
                >
                    <Icon
                        aria-hidden
                        className={cn('imcrm-h-4 imcrm-w-4 imcrm-shrink-0', content.tone === 'ok' ? 'imcrm-text-success' : 'imcrm-text-warning')}
                    />
                    <span className="imcrm-min-w-0">{content.text}</span>
                    {session === 'later' && (
                        <button
                            type="button"
                            onClick={onSignIn}
                            className="imcrm-pointer-events-auto imcrm--my-2 imcrm-inline-flex imcrm-min-h-[40px] imcrm-shrink-0 imcrm-items-center imcrm-rounded-md imcrm-px-1.5 imcrm-font-semibold imcrm-text-primary imcrm-underline-offset-2 hover:imcrm-underline focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                        >
                            {__('Volver a entrar')}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
