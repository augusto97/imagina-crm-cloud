import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { portalApi } from '@/cloud-portal/portalClient';
import { useToast } from '@/components/ui/toast';
import { ConnectionBar } from '@/lib/safety/ConnectionBar';
import { watchConnection } from '@/lib/safety/connectionWatch';
import { watchMutationErrors } from '@/lib/safety/mutationNotices';
import { ReloginDialog } from '@/lib/safety/ReloginDialog';
import { watchSession, type SessionWatch } from '@/lib/safety/sessionWatch';
import { useSafety } from '@/lib/safety/store';

/**
 * v0.1.525 — Lo mismo que `AppSafety`, para el portal del cliente. Aquí se entra
 * con un enlace que llega por correo (o con contraseña, si la empresa la
 * permite): quien abre el enlace en otra pestaña vuelve a esta y sigue.
 */
export default function PortalSafety({ userId, password, empresa }: { userId: number; password: boolean; empresa: string | null }): JSX.Element | null {
    const qc = useQueryClient();
    const toast = useToast();
    const session = useSafety((s) => s.session);
    const watch = useRef<SessionWatch | null>(null);
    const latest = useRef({ toast, userId });
    latest.current = { toast, userId };

    useEffect(() => {
        const sessionWatch = watchSession({
            whoami: async () => String((await portalApi.portalMe()).user_id),
            current: () => String(latest.current.userId),
            onRenewed: () => void qc.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' }),
            onOther: () => {
                qc.clear();
                window.location.replace('/portal');
            },
        });
        watch.current = sessionWatch;
        const offConnection = watchConnection(qc);
        const offMutations = watchMutationErrors(qc, (title, description) => latest.current.toast.error(title, description || undefined));
        return () => {
            sessionWatch.dispose();
            offConnection();
            offMutations();
        };
    }, [qc]);

    return (
        <>
            <ConnectionBar onSignIn={() => useSafety.setState({ session: 'ask' })} />
            {session === 'ask' && (
                <PortalRelogin password={password} empresa={empresa} onDone={() => void watch.current?.recheck()} onLater={() => watch.current?.later()} />
            )}
        </>
    );
}

const FIELD = 'imcrm-h-11 imcrm-w-full imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-3 imcrm-text-sm';

function PortalRelogin({
    password: allowsPassword,
    empresa,
    onDone,
    onLater,
}: {
    password: boolean;
    empresa: string | null;
    onDone: () => void;
    onLater: () => void;
}): JSX.Element {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState<'password' | 'link' | null>(null);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const run = async (kind: 'password' | 'link'): Promise<void> => {
        if (!email.includes('@')) {
            setError('Escribe tu correo.');
            return;
        }
        setBusy(kind);
        setError(null);
        try {
            if (kind === 'password') {
                await portalApi.portalLogin({ email: email.trim(), password, empresa });
                onDone();
            } else {
                await portalApi.portalRequestAccess(email.trim(), empresa);
                setSent(true);
            }
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : 'No se pudo entrar. Inténtalo de nuevo.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <ReloginDialog
            otherTabHref="/portal"
            onLater={onLater}
            description={
                sent
                    ? 'Si ese correo tiene acceso, en unos segundos te llega un enlace. Ábrelo y vuelve a esta pestaña: sigues donde estabas.'
                    : allowsPassword
                      ? 'Lo que tienes abierto sigue aquí: al entrar continúas donde estabas.'
                      : 'Escribe tu correo y te mandamos un enlace para entrar. Lo que tienes abierto sigue aquí.'
            }
        >
            {!sent && (
                <form
                    className="imcrm-space-y-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void run(allowsPassword ? 'password' : 'link');
                    }}
                >
                    <input
                        type="email"
                        required
                        aria-label="Tu correo"
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="tu@email.com"
                        className={FIELD}
                    />
                    {allowsPassword && (
                        <input
                            type="password"
                            required
                            aria-label="Contraseña"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Contraseña"
                            className={FIELD}
                        />
                    )}
                    {error !== null && (
                        <p role="alert" className="imcrm-text-sm imcrm-text-destructive">
                            {error}
                        </p>
                    )}
                    <button
                        type="submit"
                        disabled={busy !== null}
                        className="imcrm-h-11 imcrm-w-full imcrm-rounded-md imcrm-bg-primary imcrm-text-sm imcrm-font-medium imcrm-text-primary-foreground disabled:imcrm-opacity-60"
                    >
                        {allowsPassword ? (busy === 'password' ? 'Entrando…' : 'Entrar y continuar') : busy === 'link' ? 'Enviando…' : 'Enviarme un enlace'}
                    </button>
                    {allowsPassword && (
                        <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void run('link')}
                            className="imcrm-min-h-[40px] imcrm-w-full imcrm-text-center imcrm-text-[13px] imcrm-font-medium imcrm-text-muted-foreground hover:imcrm-text-foreground"
                        >
                            {busy === 'link' ? 'Enviando…' : 'Mejor envíame un enlace por correo'}
                        </button>
                    )}
                </form>
            )}
        </ReloginDialog>
    );
}
