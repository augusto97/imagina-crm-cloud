import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, LogOut, MailCheck, MailWarning, Monitor, Smartphone } from 'lucide-react';

import { PersonalTokensCard } from '@/admin/settings/PersonalTokensCard';
import { TwoFactorCard } from '@/admin/settings/TwoFactorCard';
import { api, useSession } from '@/cloud/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { describeDevice } from '@/lib/deviceLabel';
import { __ } from '@/lib/i18n';
import { CAP, useCan } from '@/lib/permissions';
import { useIsGuest } from '@/lib/guest';
import { loadFailed } from '@/lib/queryState';
import { formatDateTimeStr } from '@/lib/tenantFormat';
import { PlanModuleGate } from '@/components/PlanModuleNotice';

/**
 * v0.1.116 — Seguridad de la cuenta: cambiar la contraseña estando adentro
 * (antes sólo se podía por el email de "olvidé mi contraseña") y ver/cerrar
 * las sesiones abiertas en otros dispositivos.
 *
 * El id de cada sesión es un hash del token — el token nunca sale del
 * servidor, así que este panel no puede filtrar credenciales.
 */

export function SecurityCard(): JSX.Element {
    const qc = useQueryClient();
    const toast = useToast();
    const user = useSession((s) => s.user);
    const [resent, setResent] = useState(false);
    // C2/C3 — conectar Claude o Cursor por MCP es usar el asistente IA.
    const canAssistant = useCan(CAP.USE_AI_ASSISTANT);
    const isGuest = useIsGuest();
    const canUseAssistant = canAssistant && !isGuest;
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [repeat, setRepeat] = useState('');
    // SEC-46 — «Cerrar las demás» pide la contraseña.
    const [closingOthers, setClosingOthers] = useState(false);
    const [othersPassword, setOthersPassword] = useState('');

    const sessions = useQuery({
        queryKey: ['account-sessions'],
        queryFn: async () => (await api.activeSessions()).data,
        staleTime: 15_000,
    });

    const change = useMutation({
        mutationFn: () => api.changePassword({ current_password: current, new_password: next }),
        onSuccess: (res) => {
            setCurrent('');
            setNext('');
            setRepeat('');
            void qc.invalidateQueries({ queryKey: ['account-sessions'] });
            // SEC-46 — también se desconectan los tokens de acceso y las
            // conexiones (Claude, Cursor, la API): se dice para que nadie se
            // sorprenda cuando una integración pida reconectarse.
            void qc.invalidateQueries({ queryKey: ['personal-tokens'] });
            const notes = [
                res.revoked_sessions > 0 ? `${__('Se cerraron')} ${res.revoked_sessions} ${__('sesiones en otros dispositivos.')}` : '',
                res.revoked_tokens > 0
                    ? `${__('Se desconectaron')} ${res.revoked_tokens} ${__('tokens de acceso y conexiones (API, Claude, Cursor): vuelve a conectarlos.')}`
                    : '',
            ].filter(Boolean);
            toast.success(__('Contraseña actualizada'), notes.length > 0 ? notes.join(' ') : undefined);
        },
        onError: (err: unknown) => {
            toast.error(
                __('No se pudo cambiar la contraseña'),
                err instanceof Error ? err.message : undefined,
            );
        },
    });

    const revokeOne = useMutation({
        meta: { errorNotice: __('No se pudo cerrar esa sesión') },
        mutationFn: (id: string) => api.revokeSession(id),
        onSuccess: () => void qc.invalidateQueries({ queryKey: ['account-sessions'] }),
    });

    const revokeOthers = useMutation({
        mutationFn: () => api.revokeOtherSessions(othersPassword),
        onSuccess: (res) => {
            setClosingOthers(false);
            setOthersPassword('');
            void qc.invalidateQueries({ queryKey: ['account-sessions'] });
            toast.success(`${__('Sesiones cerradas:')} ${res.revoked_sessions}`);
        },
        onError: (err: unknown) =>
            toast.error(__('No se pudieron cerrar las sesiones'), err instanceof Error ? err.message : undefined),
    });

    const mismatch = repeat !== '' && next !== repeat;
    const canSubmit = current !== '' && next.length >= 8 && next === repeat && !change.isPending;
    const list = sessions.data ?? [];
    const others = list.filter((s) => !s.current).length;

    const resend = useMutation({
        mutationFn: () => api.resendEmailVerification(),
        onSuccess: () => {
            setResent(true);
            toast.success(__('Te reenviamos el correo de verificación'));
        },
        // v0.1.238 — sin correo de plataforma el servidor lo dice (503): se
        // muestra en vez de quedar en silencio.
        onError: (err) => toast.error(__('No se pudo reenviar'), err instanceof Error ? err.message : undefined),
    });

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-8">
            {/* ── Verificación del email (v0.1.118) ──────────────────── */}
            {user !== null && user.email_verified === false && (
                <section className="imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-warning/30 imcrm-bg-warning/10 imcrm-p-4">
                    <MailWarning className="imcrm-mt-0.5 imcrm-h-5 imcrm-w-5 imcrm-shrink-0 imcrm-text-warning" />
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-2">
                        <div>
                            <p className="imcrm-text-sm imcrm-font-medium imcrm-text-foreground">
                                {__('Confirma tu dirección de correo')}
                            </p>
                            <p className="imcrm-text-sm imcrm-text-muted-foreground">
                                {__('Te mandamos un enlace a')} <strong>{user.email}</strong>.{' '}
                                {__('Sirve para recuperar tu cuenta y recibir avisos importantes.')}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            className="imcrm-self-start"
                            disabled={resend.isPending || resent}
                            onClick={() => resend.mutate()}
                        >
                            {resent ? (
                                <>
                                    <MailCheck className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5" />
                                    {__('Correo enviado')}
                                </>
                            ) : (
                                __('Reenviar el correo')
                            )}
                        </Button>
                    </div>
                </section>
            )}

            {/* ── Contraseña ─────────────────────────────────────────── */}
            <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                <div>
                    <h2 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-base imcrm-font-semibold">
                        <KeyRound className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                        {__('Contraseña')}
                    </h2>
                    <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                        {__('Al cambiarla se cierran las sesiones de los otros dispositivos y se desconectan los tokens de acceso (API, Claude, Cursor). Esta sesión sigue abierta.')}
                    </p>
                </div>

                <form
                    className="imcrm-flex imcrm-max-w-md imcrm-flex-col imcrm-gap-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (canSubmit) change.mutate();
                    }}
                >
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                        <Label htmlFor="pw-current">{__('Contraseña actual')}</Label>
                        <Input
                            id="pw-current"
                            type="password"
                            autoComplete="current-password"
                            value={current}
                            onChange={(e) => setCurrent(e.target.value)}
                        />
                    </div>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                        <Label htmlFor="pw-new">{__('Contraseña nueva')}</Label>
                        <Input
                            id="pw-new"
                            type="password"
                            autoComplete="new-password"
                            value={next}
                            onChange={(e) => setNext(e.target.value)}
                        />
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            {__('Mínimo 8 caracteres.')}
                        </p>
                    </div>
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                        <Label htmlFor="pw-repeat">{__('Repetir la nueva')}</Label>
                        <Input
                            id="pw-repeat"
                            type="password"
                            autoComplete="new-password"
                            value={repeat}
                            onChange={(e) => setRepeat(e.target.value)}
                            aria-invalid={mismatch}
                        />
                        {mismatch && (
                            <p role="alert" className="imcrm-text-xs imcrm-text-destructive">
                                {__('Las contraseñas no coinciden.')}
                            </p>
                        )}
                    </div>
                    <Button type="submit" disabled={!canSubmit} className="imcrm-self-start">
                        {change.isPending && <Loader2 className="imcrm-mr-2 imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />}
                        {__('Cambiar contraseña')}
                    </Button>
                </form>
            </section>

            {/* ── Verificación en dos pasos (v0.1.120) ───────────────── */}
            <TwoFactorCard />

            {/* ── Tokens de acceso personal / MCP (v0.1.183) ─────────── */}
            {canUseAssistant && (
                <PlanModuleGate module="api" compact>
                    <PersonalTokensCard />
                </PlanModuleGate>
            )}

            {/* ── Dispositivos ───────────────────────────────────────── */}
            <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-3">
                    <div>
                        <h2 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-base imcrm-font-semibold">
                            <Monitor className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                            {__('Dispositivos conectados')}
                        </h2>
                        <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                            {__('Dónde está abierta tu cuenta. Si ves algo que no reconoces, ciérralo y cambia la contraseña.')}
                        </p>
                    </div>
                    {others > 0 && !closingOthers && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setClosingOthers(true)}
                            className="imcrm-shrink-0"
                        >
                            <LogOut className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5" />
                            {__('Cerrar las demás')}
                        </Button>
                    )}
                </div>

                {closingOthers && (
                    <form
                        className="imcrm-flex imcrm-max-w-sm imcrm-flex-col imcrm-gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (othersPassword !== '') revokeOthers.mutate();
                        }}
                    >
                        <Label htmlFor="sessions-pw">{__('Confirma con tu contraseña')}</Label>
                        <Input
                            id="sessions-pw"
                            type="password"
                            autoComplete="current-password"
                            autoFocus
                            value={othersPassword}
                            onChange={(e) => setOthersPassword(e.target.value)}
                        />
                        <div className="imcrm-flex imcrm-gap-2">
                            <Button type="submit" size="sm" disabled={othersPassword === '' || revokeOthers.isPending}>
                                {revokeOthers.isPending && <Loader2 className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                                {__('Cerrar las demás')}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setClosingOthers(false);
                                    setOthersPassword('');
                                }}
                            >
                                {__('Cancelar')}
                            </Button>
                        </div>
                    </form>
                )}

                {sessions.isLoading ? (
                    <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Cargando…')}</p>
                ) : loadFailed(sessions) ? (
                    <p className="imcrm-text-sm imcrm-text-muted-foreground">
                        {sessions.error instanceof Error ? sessions.error.message : __('No se pudo cargar.')}
                    </p>
                ) : (
                    <ul className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card">
                        {list.map((s) => {
                            const device = describeDevice(s.user_agent);
                            const Icon = device.mobile ? Smartphone : Monitor;
                            return (
                                <li
                                    key={s.id}
                                    className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-px-4 imcrm-py-3"
                                >
                                    <span className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted imcrm-text-muted-foreground imcrm-ring-1 imcrm-ring-border">
                                        <Icon className="imcrm-h-4 imcrm-w-4" />
                                    </span>
                                    <div className="imcrm-min-w-0 imcrm-flex-1">
                                        <p className="imcrm-text-sm imcrm-font-medium imcrm-text-foreground">
                                            {device.label}
                                            {s.current && (
                                                <span className="imcrm-ml-2 imcrm-rounded imcrm-bg-primary/10 imcrm-px-1.5 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-text-primary">
                                                    {__('este dispositivo')}
                                                </span>
                                            )}
                                            {s.impersonated && (
                                                <span className="imcrm-ml-2 imcrm-rounded imcrm-bg-warning/10 imcrm-px-1.5 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-text-[hsl(var(--imcrm-warning-ink))]">
                                                    {__('soporte')}
                                                </span>
                                            )}
                                        </p>
                                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                            {s.ip !== '' ? `${s.ip} · ` : ''}
                                            {__('última actividad')} {formatDateTimeStr(s.last_seen_at)}
                                        </p>
                                    </div>
                                    {!s.current && (
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            disabled={revokeOne.isPending}
                                            onClick={() => revokeOne.mutate(s.id)}
                                            aria-label={`${__('Cerrar la sesión de')} ${device.label}`}
                                        >
                                            {__('Cerrar')}
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
        </div>
    );
}
