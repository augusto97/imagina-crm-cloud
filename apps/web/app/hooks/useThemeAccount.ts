import { useEffect } from 'react';
import type { SessionUser } from '@imagina-base/shared';

import { useToastOptional } from '@/components/ui/toast';
import { api as cloudApi, useSession } from '@/cloud/session';
import { __ } from '@/lib/i18n';
import { adoptAccountTheme, bindThemeAccount } from '@/lib/theme';

/** Alternar claro/oscuro varias veces seguidas es UN guardado. */
const SAVE_MS = 500;

/**
 * v0.1.529 — El tema es de la CUENTA: al entrar se toma el guardado y cada
 * cambio se guarda. Mirando como otra persona (impersonación) no se toma ni se
 * guarda nada: el operador sigue con el suyo.
 */
export function useThemeAccount(user: SessionUser | null): void {
    const impersonating = useSession((s) => Boolean(s.impersonating));
    const toast = useToastOptional();
    const id = user?.id ?? null;
    const theme = user?.theme;

    useEffect(() => {
        if (id !== null && !impersonating) adoptAccountTheme(id, theme);
    }, [id, theme, impersonating]);

    useEffect(() => {
        if (id === null || impersonating) return;
        let timer: number | undefined;
        bindThemeAccount((mode) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                cloudApi.updateTheme(mode).catch(() => {
                    toast?.info(__('El tema cambió en este dispositivo'), __('No se pudo guardar en tu cuenta. Vuelve a elegirlo cuando tengas conexión.'));
                });
            }, SAVE_MS);
        });
        return () => {
            bindThemeAccount(null);
        };
    }, [id, impersonating, toast]);
}
