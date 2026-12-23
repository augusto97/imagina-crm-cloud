import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SmtpConfigPublic } from '@imagina-base/shared';
import { CloudApiError } from '@/lib/cloud/client';
import { loadFailed } from '@/lib/queryState';
import { Mail } from 'lucide-react';
import { api } from '@/cloud/session';
import { formatSmtpRate, parseSmtpRate } from './smtpHelp';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type Form = {
    host: string;
    port: string;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    /** v0.1.434 — correos por segundo (vacío = 1). */
    rate: string;
};

const EMPTY: Form = { host: '', port: '587', secure: false, user: '', pass: '', from: '', rate: '' };

/**
 * Config SMTP de plataforma (ADR-S11). Sólo la ve el superadmin: si
 * `GET /system/smtp` responde 403, el componente no renderiza nada. El
 * password nunca vuelve del backend; se deja en blanco (dejarlo vacío al
 * guardar borra la contraseña, así que se advierte). Un botón envía un correo
 * de prueba con la config recién guardada.
 */
export function SmtpSettingsPanel(): JSX.Element | null {
    const qc = useQueryClient();
    const smtpQ = useQuery({
        queryKey: ['smtp-config'],
        queryFn: () => api.smtpGet(),
        retry: false,
    });

    const [form, setForm] = useState<Form>(EMPTY);
    const [testTo, setTestTo] = useState('');
    const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

    useEffect(() => {
        const c = smtpQ.data;
        if (!c) return;
        setForm({
            host: c.host,
            port: String(c.port || 587),
            secure: c.secure,
            user: c.user,
            pass: '',
            from: c.from,
            rate: formatSmtpRate(c.max_per_second),
        });
    }, [smtpQ.data]);

    const save = useMutation({
        mutationFn: () =>
            api.smtpSet({
                host: form.host.trim(),
                port: Number(form.port) || 587,
                secure: form.secure,
                user: form.user.trim(),
                pass: form.pass,
                from: form.from.trim(),
                max_per_second: parseSmtpRate(form.rate) ?? null,
            }),
        onSuccess: () => {
            setNotice({ kind: 'ok', text: 'Configuración SMTP guardada.' });
            void qc.invalidateQueries({ queryKey: ['smtp-config'] });
        },
        onError: (e) =>
            setNotice({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo guardar.' }),
    });

    const sendTest = useMutation({
        mutationFn: () => api.smtpTest(testTo.trim()),
        onSuccess: () =>
            setNotice({ kind: 'ok', text: `Correo de prueba encolado hacia ${testTo.trim()}.` }),
        onError: (e) =>
            setNotice({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo enviar la prueba.' }),
    });

    // 403 (no superadmin) o cualquier error → ocultar el panel.
    if (loadFailed(smtpQ)) {
        if (smtpQ.error instanceof CloudApiError) {
            // 403 esperado para no-superadmin; otros errores tampoco bloquean.
        }
        return null;
    }
    if (!smtpQ.data) return null;

    const c: SmtpConfigPublic = smtpQ.data;
    const rateOk = parseSmtpRate(form.rate) !== undefined;
    const canSave = form.host.trim().length > 0 && form.from.trim().length > 0 && rateOk && !save.isPending;

    return (
        <Card>
            <CardHeader>
                <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-3">
                    <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                        <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                            <Mail className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        </span>
                        <div>
                            <CardTitle>Correo (SMTP)</CardTitle>
                            <CardDescription>
                                Servidor de envío para recuperación de accesos, magic links y notificaciones (superadmin).
                            </CardDescription>
                        </div>
                    </div>
                    <Badge dot variant={c.configured ? 'success' : 'secondary'} className="imcrm-shrink-0">
                        {c.configured ? 'Configurado' : 'Sin configurar'}
                    </Badge>
                </div>
            </CardHeader>
            <CardContent className="imcrm-space-y-4 imcrm-pt-0">
            {/* v0.1.238 — qué depende de este SMTP, dicho sin vueltas. */}
            {!c.configured && (
                <div className="imcrm-rounded-md imcrm-border imcrm-border-rose-500/30 imcrm-bg-rose-500/10 imcrm-p-3 imcrm-text-sm imcrm-text-rose-900 dark:imcrm-text-rose-200" role="alert" data-testid="smtp-account-warning">
                    <p className="imcrm-font-medium">Sin este SMTP, los correos de cuenta no se envían.</p>
                    <p className="imcrm-mt-1 imcrm-text-xs">
                        La verificación del email al registrarse, la recuperación de contraseña y las invitaciones de usuarios no son de ninguna empresa, así que no pueden salir por el SMTP que configura cada empresa en sus Ajustes: salen por éste. Mira qué pasó con cada correo en la pestaña «Diagnóstico».
                    </p>
                </div>
            )}
            {c.password_unreadable && (
                <div className="imcrm-rounded-md imcrm-border imcrm-border-amber-500/30 imcrm-bg-amber-500/10 imcrm-p-3 imcrm-text-sm imcrm-text-amber-900 dark:imcrm-text-amber-200" role="alert">
                    La contraseña guardada no se puede leer con la clave actual del servidor: los correos no están saliendo. Escríbela de nuevo y guarda.
                </div>
            )}
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    if (canSave) save.mutate();
                }}
                className="imcrm-space-y-4"
            >
            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-3 sm:imcrm-grid-cols-2">
                <Field label="Host">
                    <input
                        className={inputCls}
                        value={form.host}
                        onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
                        placeholder="smtp.tu-proveedor.com"
                    />
                </Field>
                <Field label="Puerto">
                    <input
                        className={inputCls}
                        value={form.port}
                        inputMode="numeric"
                        onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))}
                        placeholder="587"
                    />
                </Field>
                <Field label="Usuario">
                    <input
                        className={inputCls}
                        value={form.user}
                        onChange={(e) => setForm((f) => ({ ...f, user: e.target.value }))}
                        placeholder="apikey / usuario"
                        autoComplete="off"
                    />
                </Field>
                <Field label={c.configured ? 'Contraseña (dejar vacío = mantener)' : 'Contraseña'}>
                    <input
                        className={inputCls}
                        type="password"
                        value={form.pass}
                        onChange={(e) => setForm((f) => ({ ...f, pass: e.target.value }))}
                        placeholder={c.configured ? '••••••••' : ''}
                        autoComplete="new-password"
                    />
                </Field>
                <Field label="Remitente (From)">
                    <input
                        className={inputCls}
                        value={form.from}
                        onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))}
                        placeholder="Mi empresa <no-reply@tu-dominio.com>"
                    />
                </Field>
                <Field label="Correos por segundo">
                    <input
                        className={inputCls}
                        value={form.rate}
                        inputMode="decimal"
                        placeholder="1"
                        aria-invalid={!rateOk}
                        data-testid="smtp-rate"
                        onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))}
                    />
                    <span
                        className={
                            rateOk
                                ? 'imcrm-block imcrm-text-xs imcrm-text-muted-foreground'
                                : 'imcrm-block imcrm-text-xs imcrm-text-rose-700 dark:imcrm-text-rose-300'
                        }
                    >
                        {rateOk
                            ? 'Los que acepta tu proveedor (vacío = 1). Los envíos se espacian para no pasarlo.'
                            : 'Escribe un número entre 0,1 y 50.'}
                    </span>
                </Field>
                <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-self-end imcrm-text-sm">
                    <input
                        type="checkbox"
                        checked={form.secure}
                        onChange={(e) => setForm((f) => ({ ...f, secure: e.target.checked }))}
                    />
                    Conexión segura (SSL/TLS, puerto 465)
                </label>
            </div>

            {c.configured && form.pass.length === 0 && (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    Deja la contraseña vacía para conservar la actual. Escribe una nueva sólo si quieres cambiarla.
                </p>
            )}

            {notice && (
                <div
                    className={[
                        'imcrm-rounded-md imcrm-p-2 imcrm-text-sm',
                        notice.kind === 'ok'
                            ? 'imcrm-bg-emerald-100 imcrm-text-emerald-800'
                            : 'imcrm-bg-rose-100 imcrm-text-rose-800',
                    ].join(' ')}
                >
                    {notice.text}
                </div>
            )}

            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-end imcrm-gap-2">
                <Button type="submit" size="sm" disabled={!canSave}>
                    {save.isPending ? 'Guardando…' : 'Guardar'}
                </Button>
                <div className="imcrm-ml-auto imcrm-flex imcrm-items-end imcrm-gap-2">
                    <Field label="Enviar prueba a">
                        <input
                            className={inputCls}
                            value={testTo}
                            onChange={(e) => setTestTo(e.target.value)}
                            placeholder="tu@correo.com"
                        />
                    </Field>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => sendTest.mutate()}
                        disabled={!testTo.includes('@') || sendTest.isPending}
                    >
                        {sendTest.isPending ? 'Enviando…' : 'Probar'}
                    </Button>
                </div>
            </div>
            </form>
            </CardContent>
        </Card>
    );
}

const inputCls =
    'imcrm-w-full imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-3 imcrm-py-1.5 imcrm-text-sm';

function Field({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
    return (
        <label className="imcrm-block imcrm-space-y-1">
            <span className="imcrm-text-xs imcrm-text-muted-foreground">{label}</span>
            {children}
        </label>
    );
}
