import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';

import { api } from '@/cloud/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { copyText } from '@/lib/copyText';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';

/**
 * v0.1.120 — Verificación en dos pasos (TOTP).
 *
 * El alta es de dos pasos a propósito: el servidor PROPONE un secreto y recién
 * lo activa cuando el usuario confirma un código — así nadie queda encerrado
 * afuera por haber escaneado mal el QR.
 *
 * SEC-46 — Empezar el alta, generar códigos nuevos y desactivar piden la
 * contraseña (con una sesión robada sola no alcanza). La del alta se pide una
 * vez y se reusa al confirmar el código.
 */

type Confirming = 'setup' | 'regenerate' | 'disable';

/** El QR se dibuja en el cliente y sólo cuando hace falta (import diferido). */
function QrCanvas({ value }: { value: string }): JSX.Element {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        let alive = true;
        void import('qrcode').then((mod) => {
            if (alive && ref.current) {
                void mod.default.toCanvas(ref.current, value, { width: 190, margin: 1 });
            }
        });
        return () => {
            alive = false;
        };
    }, [value]);
    return (
        <canvas
            ref={ref}
            className="imcrm-rounded-md imcrm-bg-white imcrm-p-2 imcrm-ring-1 imcrm-ring-border"
        />
    );
}

function CopyButton({ text, label }: { text: string; label: string }): JSX.Element {
    const [done, setDone] = useState(false);
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
                void copyText(text).then(() => {
                    setDone(true);
                    window.setTimeout(() => setDone(false), 1500);
                }, () => undefined);
            }}
        >
            {done ? (
                <Check className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5" />
            ) : (
                <Copy className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5" />
            )}
            {done ? __('¡Copiado!') : label}
        </Button>
    );
}

export function TwoFactorCard(): JSX.Element {
    const qc = useQueryClient();
    const toast = useToast();
    const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
    const [code, setCode] = useState('');
    const [codes, setCodes] = useState<string[] | null>(null);
    const [password, setPassword] = useState('');
    /** La contraseña con la que se empezó el alta (se manda de nuevo al activar). */
    const [setupPassword, setSetupPassword] = useState('');
    const [confirming, setConfirming] = useState<Confirming | null>(null);

    const status = useQuery({
        queryKey: ['two-factor'],
        queryFn: () => api.twoFactorStatus(),
        staleTime: 15_000,
    });

    const closeConfirm = (): void => {
        setConfirming(null);
        setPassword('');
    };

    const start = useMutation({
        mutationFn: (pw: string) => api.setupTwoFactor(pw),
        onSuccess: (data, pw) => {
            setSetup(data);
            setSetupPassword(pw);
            setCode('');
            closeConfirm();
        },
        onError: (e: unknown) =>
            toast.error(__('No se pudo iniciar'), e instanceof Error ? e.message : undefined),
    });

    const enable = useMutation({
        mutationFn: () => api.enableTwoFactor(code, setupPassword),
        onSuccess: (data) => {
            setSetup(null);
            setCode('');
            setSetupPassword('');
            setCodes(data.backup_codes);
            void qc.invalidateQueries({ queryKey: ['two-factor'] });
            void qc.invalidateQueries({ queryKey: ['me'] });
            toast.success(__('Verificación en dos pasos activada'));
        },
        onError: (e: unknown) =>
            toast.error(__('No se pudo activar'), e instanceof Error ? e.message : undefined),
    });

    const regenerate = useMutation({
        mutationFn: (pw: string) => api.regenerateBackupCodes(pw),
        onSuccess: (data) => {
            setCodes(data.backup_codes);
            closeConfirm();
            void qc.invalidateQueries({ queryKey: ['two-factor'] });
        },
        onError: (e: unknown) =>
            toast.error(__('No se pudieron generar los códigos'), e instanceof Error ? e.message : undefined),
    });

    const disable = useMutation({
        mutationFn: (pw: string) => api.disableTwoFactor(pw),
        onSuccess: () => {
            closeConfirm();
            setCodes(null);
            void qc.invalidateQueries({ queryKey: ['two-factor'] });
            void qc.invalidateQueries({ queryKey: ['me'] });
            toast.success(__('Verificación en dos pasos desactivada'));
        },
        onError: (e: unknown) =>
            toast.error(__('No se pudo desactivar'), e instanceof Error ? e.message : undefined),
    });

    const enabled = status.data?.enabled ?? false;
    const busy = start.isPending || regenerate.isPending || disable.isPending;
    const submitConfirm = (): void => {
        if (password === '' || confirming === null) return;
        if (confirming === 'setup') start.mutate(password);
        else if (confirming === 'regenerate') regenerate.mutate(password);
        else disable.mutate(password);
    };
    const confirmLabel =
        confirming === 'setup' ? __('Continuar') : confirming === 'regenerate' ? __('Generar códigos nuevos') : __('Desactivar');

    /** Pide la contraseña antes de la acción elegida. */
    const confirmForm = confirming !== null && (
        <form
            className="imcrm-flex imcrm-max-w-sm imcrm-flex-col imcrm-gap-2"
            onSubmit={(e) => {
                e.preventDefault();
                submitConfirm();
            }}
        >
            <Label htmlFor="mfa-pw">{__('Confirma con tu contraseña')}</Label>
            <Input
                id="mfa-pw"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
            />
            <div className="imcrm-flex imcrm-gap-2">
                <Button type="submit" size="sm" disabled={password === '' || busy}>
                    {busy && <Loader2 className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                    {confirmLabel}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={closeConfirm}>
                    {__('Cancelar')}
                </Button>
            </div>
        </form>
    );

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div>
                <h2 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-base imcrm-font-semibold">
                    <ShieldCheck className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                    {__('Verificación en dos pasos')}
                </h2>
                <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Además de la contraseña, al entrar te pedimos un código de tu teléfono. Si te roban la contraseña, no alcanza.')}
                </p>
            </div>

            {/* Códigos de respaldo recién generados: se muestran UNA vez. */}
            {codes !== null && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-warning/30 imcrm-bg-warning/10 imcrm-p-4">
                    <div>
                        <p className="imcrm-text-sm imcrm-font-medium imcrm-text-foreground">
                            {__('Guarda estos códigos de respaldo')}
                        </p>
                        <p className="imcrm-text-sm imcrm-text-muted-foreground">
                            {__('Cada uno sirve UNA vez para entrar si pierdes el teléfono. No se vuelven a mostrar.')}
                        </p>
                    </div>
                    <ul className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-1 imcrm-font-mono imcrm-text-sm sm:imcrm-grid-cols-2">
                        {codes.map((c) => (
                            <li key={c}>{c}</li>
                        ))}
                    </ul>
                    <div className="imcrm-flex imcrm-gap-2">
                        <CopyButton text={codes.join('\n')} label={__('Copiar los códigos')} />
                        <Button variant="ghost" size="sm" onClick={() => setCodes(null)}>
                            {__('Ya los guardé')}
                        </Button>
                    </div>
                </div>
            )}

            {status.isLoading ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Cargando…')}</p>
            ) : loadFailed(status) ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {status.error instanceof Error ? status.error.message : __('No se pudo cargar.')}
                </p>
            ) : enabled ? (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4">
                    <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-foreground">
                        <ShieldCheck className="imcrm-h-4 imcrm-w-4 imcrm-text-success" />
                        {__('Está activa.')}{' '}
                        <span className="imcrm-text-muted-foreground">
                            {__('Códigos de respaldo sin usar:')} {status.data?.backup_codes_left ?? 0}
                        </span>
                    </p>
                    {confirming === null ? (
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-gap-2">
                            <Button variant="outline" size="sm" onClick={() => setConfirming('regenerate')}>
                                {__('Generar códigos nuevos')}
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setConfirming('disable')}>
                                <ShieldOff className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Desactivar')}
                            </Button>
                        </div>
                    ) : (
                        confirmForm
                    )}
                </div>
            ) : setup === null ? (
                confirming === 'setup' ? (
                    confirmForm
                ) : (
                    <Button
                        variant="outline"
                        size="sm"
                        className="imcrm-self-start"
                        onClick={() => setConfirming('setup')}
                    >
                        {__('Activar')}
                    </Button>
                )
            ) : (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-4 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4 sm:imcrm-flex-row">
                    <QrCanvas value={setup.otpauth_uri} />
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-3">
                        <div>
                            <p className="imcrm-text-sm imcrm-font-medium imcrm-text-foreground">
                                {__('1. Escanea el código con tu app')}
                            </p>
                            <p className="imcrm-text-sm imcrm-text-muted-foreground">
                                {__('Google Authenticator, 1Password, Authy o la que uses. Si no puedes escanear, carga la clave a mano:')}
                            </p>
                            <p className="imcrm-mt-1 imcrm-break-all imcrm-font-mono imcrm-text-xs imcrm-text-foreground">
                                {setup.secret}
                            </p>
                            <div className="imcrm-mt-2">
                                <CopyButton text={setup.secret} label={__('Copiar la clave')} />
                            </div>
                        </div>
                        <form
                            className="imcrm-flex imcrm-flex-col imcrm-gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (code.trim().length >= 6) enable.mutate();
                            }}
                        >
                            <Label htmlFor="mfa-confirm">{__('2. Escribe el código que muestra')}</Label>
                            <Input
                                id="mfa-confirm"
                                value={code}
                                onChange={(e) => setCode(e.target.value)}
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                placeholder="000000"
                                className="imcrm-max-w-[10rem]"
                            />
                            <div className="imcrm-flex imcrm-gap-2">
                                <Button type="submit" size="sm" disabled={enable.isPending}>
                                    {enable.isPending && (
                                        <Loader2 className="imcrm-mr-2 imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />
                                    )}
                                    {__('Activar')}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setSetup(null);
                                        setCode('');
                                        setSetupPassword('');
                                    }}
                                >
                                    {__('Cancelar')}
                                </Button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </section>
    );
}
