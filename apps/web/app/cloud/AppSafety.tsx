import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthSession } from '@imagina-base/shared';

import { api, useSession } from '@/cloud/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { __ } from '@/lib/i18n';
import { ConnectionBar } from '@/lib/safety/ConnectionBar';
import { watchConnection } from '@/lib/safety/connectionWatch';
import { watchMutationErrors } from '@/lib/safety/mutationNotices';
import { ReloginDialog } from '@/lib/safety/ReloginDialog';
import { watchSession, type SessionWatch } from '@/lib/safety/sessionWatch';
import { SESSION_RENEWED, useSafety } from '@/lib/safety/store';

/**
 * v0.1.525 — Cuando algo falla, la persona se entera, entiende qué pasó y no
 * pierde nada: sesión cerrada, sin internet, servidor que no contesta y
 * acciones que fallan. Vive FUERA del árbol de la app (que se remonta al
 * cambiar de empresa) y se baja aparte: la pantalla de entrar no lo carga.
 */
export default function AppSafety(): JSX.Element | null {
    const qc = useQueryClient();
    const toast = useToast();
    const session = useSafety((s) => s.session);
    const watch = useRef<SessionWatch | null>(null);
    const toastRef = useRef(toast);
    toastRef.current = toast;

    useEffect(() => {
        const sessionWatch = watchSession({
            whoami: async () => {
                const me = await api.me();
                return idOf(me);
            },
            current: () => {
                const id = useSession.getState().user?.id;
                return id === undefined ? null : String(id);
            },
            onRenewed: () => {
                void qc.invalidateQueries({ queryKey: ['me'] });
                void qc.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });
                window.dispatchEvent(new Event(SESSION_RENEWED));
            },
            onOther: () => {
                // Nada de lo que hay en pantalla es de quien entró. Se desmonta
                // la app primero: así ni sus avisos de «cambios sin guardar»
                // frenan la recarga ni queda un dato ajeno a la vista.
                qc.clear();
                useSession.getState().clear();
                window.history.replaceState(null, '', '/');
                window.location.reload();
            },
        });
        watch.current = sessionWatch;
        const offConnection = watchConnection(qc);
        const offMutations = watchMutationErrors(qc, (title, description) => toastRef.current.error(title, description || undefined));
        return () => {
            sessionWatch.dispose();
            offConnection();
            offMutations();
        };
    }, [qc]);

    return (
        <>
            <ConnectionBar onSignIn={() => useSafety.setState({ session: 'ask' })} />
            {session === 'ask' && <Relogin onDone={(s) => watch.current?.resume(idOf(s))} onLater={() => watch.current?.later()} />}
        </>
    );
}

const idOf = (s: AuthSession): string => String(s.user.id);

function Relogin({ onDone, onLater }: { onDone: (session: AuthSession) => void; onLater: () => void }): JSX.Element {
    const user = useSession((s) => s.user);
    const impersonating = useSession((s) => s.impersonating);
    // En modo soporte la cuenta en pantalla no es la de quien está sentado aquí.
    const [email, setEmail] = useState(impersonating ? '' : (user?.email ?? ''));
    const [password, setPassword] = useState('');
    const [challenge, setChallenge] = useState<string | null>(null);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: React.FormEvent): Promise<void> => {
        e.preventDefault();
        e.stopPropagation();
        setBusy(true);
        setError(null);
        try {
            const result = challenge !== null ? await api.loginTwoFactor({ challenge, code }) : await api.login({ email: email.trim(), password });
            if ('mfa_required' in result) {
                setChallenge(result.challenge);
                setPassword('');
                return;
            }
            // Primero se compara quién entró: si es otra persona no se toca nada más.
            onDone(result);
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : __('No se pudo entrar. Inténtalo de nuevo.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <ReloginDialog
            otherTabHref="/"
            onLater={onLater}
            description={
                impersonating
                    ? __('Se terminó el modo soporte. Entra con tu cuenta: la pantalla se recarga.')
                    : challenge !== null
                      ? __('Escribe el código de 6 dígitos de tu app de autenticación.')
                      : __('Lo que tienes abierto sigue aquí: al entrar continúas donde estabas y se guarda lo que quedó pendiente.')
            }
        >
            <form className="imcrm-space-y-3" onSubmit={(e) => void submit(e)}>
                {challenge !== null ? (
                    <div className="imcrm-space-y-1.5">
                        <Label htmlFor="relogin-code">{__('Código')}</Label>
                        <Input
                            id="relogin-code"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            autoComplete="one-time-code"
                            autoFocus
                            required
                            className="imcrm-h-11"
                        />
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Si perdiste el teléfono, usa uno de tus códigos de respaldo.')}</p>
                    </div>
                ) : (
                    <>
                        <div className="imcrm-space-y-1.5">
                            <Label htmlFor="relogin-email">{__('Correo')}</Label>
                            <Input
                                id="relogin-email"
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete="username"
                                required
                                className="imcrm-h-11"
                            />
                        </div>
                        <div className="imcrm-space-y-1.5">
                            <Label htmlFor="relogin-password">{__('Contraseña')}</Label>
                            <Input
                                id="relogin-password"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                autoComplete="current-password"
                                required
                                className="imcrm-h-11"
                            />
                        </div>
                    </>
                )}
                {error !== null && (
                    <p role="alert" className="imcrm-text-sm imcrm-text-destructive">
                        {error}
                    </p>
                )}
                <Button type="submit" className="imcrm-h-11 imcrm-w-full" disabled={busy}>
                    {busy ? __('Entrando…') : __('Entrar y continuar')}
                </Button>
            </form>
        </ReloginDialog>
    );
}
