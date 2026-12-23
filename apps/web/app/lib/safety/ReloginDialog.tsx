import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { LockKeyhole } from 'lucide-react';

import { __ } from '@/lib/i18n';

/**
 * v0.1.525 — El marco de «Tu sesión se cerró. Vuelve a entrar». Va por encima de
 * todo (también de una confirmación abierta) y no se cierra por error con Esc ni
 * tocando fuera: «Ahora no» la cierra y deja la barra con el botón para volver.
 */
export function ReloginDialog({
    description,
    children,
    otherTabHref,
    onLater,
}: {
    description: string;
    children: ReactNode;
    otherTabHref: string;
    onLater: () => void;
}): JSX.Element {
    return (
        <Dialog.Root open>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-[99995] imcrm-bg-black/50 imcrm-animate-in imcrm-fade-in" />
                <Dialog.Content
                    data-testid="relogin"
                    onEscapeKeyDown={(e) => e.preventDefault()}
                    onInteractOutside={(e) => e.preventDefault()}
                    // Al primer campo vacío. Aquí y no con `autoFocus`: una ficha
                    // abierta debajo todavía retiene el foco cuando se dibuja esto.
                    onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        const inputs = [...(e.currentTarget as HTMLElement).querySelectorAll('input')];
                        (inputs.find((el) => el.value === '') ?? inputs[0])?.focus();
                    }}
                    className="imcrm-fixed imcrm-left-1/2 imcrm-top-1/2 imcrm-z-[99996] imcrm-max-h-[calc(100dvh-2rem)] imcrm-w-[calc(100%-2rem)] imcrm-max-w-sm imcrm--translate-x-1/2 imcrm--translate-y-1/2 imcrm-overflow-y-auto imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-5 imcrm-shadow-xl"
                >
                    <div className="imcrm-mb-4 imcrm-flex imcrm-items-start imcrm-gap-3">
                        <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-primary/10">
                            <LockKeyhole aria-hidden className="imcrm-h-4 imcrm-w-4 imcrm-text-primary" />
                        </span>
                        <div className="imcrm-min-w-0 imcrm-space-y-1">
                            <Dialog.Title className="imcrm-text-base imcrm-font-semibold imcrm-text-foreground">
                                {__('Tu sesión se cerró. Vuelve a entrar')}
                            </Dialog.Title>
                            <Dialog.Description className="imcrm-text-sm imcrm-leading-relaxed imcrm-text-muted-foreground">{description}</Dialog.Description>
                        </div>
                    </div>
                    {children}
                    <div className="imcrm-mt-3 imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-x-3 imcrm-text-[13px]">
                        <a
                            href={otherTabHref}
                            target="_blank"
                            rel="noreferrer"
                            className="imcrm-inline-flex imcrm-min-h-[40px] imcrm-items-center imcrm-rounded-md imcrm-font-medium imcrm-text-primary hover:imcrm-underline focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                        >
                            {__('Entrar en otra pestaña')}
                        </a>
                        <button
                            type="button"
                            onClick={onLater}
                            className="imcrm-inline-flex imcrm-min-h-[40px] imcrm-items-center imcrm-rounded-md imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                        >
                            {__('Ahora no')}
                        </button>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
