import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customDomainInputSchema, type DomainDnsReport, type DomainKind } from '@imagina-base/shared';
import { Check, Copy, Globe, UsersRound } from 'lucide-react';

import { api, useSession } from '@/cloud/session';
import { CloudApiError } from '@/lib/cloud/client';
import { copyText } from '@/lib/copyText';
import { loadFailed } from '@/lib/queryState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const DNS_STATUS_META: Record<
    DomainDnsReport['status'],
    { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' }
> = {
    ok: { label: 'Configurado', variant: 'success' },
    partial: { label: 'Parcial', variant: 'warning' },
    missing: { label: 'Falta', variant: 'destructive' },
    unknown: { label: 'Desconocido', variant: 'secondary' },
};

/** Mensajes claros para los errores tipados del backend (ADR-S17). */
function saveErrorText(e: unknown): string {
    if (e instanceof CloudApiError) {
        if (e.code === 'domain_reserved') {
            return 'Ese dominio está reservado por la plataforma: usa un dominio propio (ej. crm.tuempresa.com).';
        }
        if (e.code === 'domain_taken') {
            return 'Ese dominio ya está en uso por otra empresa.';
        }
        if (e.code === 'admin_only') {
            return 'El dominio lo configura un administrador de la empresa.';
        }
        return e.message;
    }
    return 'No se pudo guardar el dominio.';
}

/**
 * Card "Dominio personalizado" de Ajustes → Marca (ADR-S17, white-label
 * completo): la empresa accede a la app por su subdominio incluido
 * (`slug.base`, automático) o por su propio dominio (CNAME hacia la
 * plataforma + certificado on-demand). Sólo admin (misma sección gateada que
 * la card de Marca; el backend igualmente exige admin en las mutaciones).
 * "Verificar DNS" resuelve el apuntamiento en vivo, mismo patrón que los
 * registros SPF/DKIM/DMARC del panel SMTP.
 */
/**
 * v0.1.245 — `kind="portal"`: el dominio APARTE del portal de clientes
 * (`clientes.tuempresa.com`). Abre directo el portal con la marca de la
 * empresa —el cliente nunca ve el login del equipo— y los enlaces de acceso
 * salen por él. Mismo ciclo que el del equipo: pedido → TXT → CNAME.
 */
export function DomainPanel({
    kind = 'app',
    shop = null,
    onChanged,
}: {
    kind?: DomainKind;
    /** v0.1.423 — El dominio de una TIENDA (Editor de la tienda → Dominio y Google). */
    shop?: { id: number; name: string } | null;
    onChanged?: () => void;
} = {}): JSX.Element | null {
    const qc = useQueryClient();
    const tenantId = useSession((s) => s.activeTenantId);
    const isPortal = kind === 'portal' && !shop;
    const scope = shop ? `shop-${shop.id}` : kind;
    const src = shop
        ? {
              get: () => api.shopDomainGet(shop.id),
              set: (domain: string) => api.shopDomainSet(shop.id, { domain }),
              clear: () => api.shopDomainClear(shop.id),
              verify: () => api.shopDomainVerify(shop.id),
              dns: () => api.shopDomainDns(shop.id),
          }
        : {
              get: () => api.tenantDomainGet(kind),
              set: (domain: string) => api.tenantDomainSet({ domain }, kind),
              clear: () => api.tenantDomainClear(kind),
              verify: () => api.tenantDomainVerify(kind),
              dns: () => api.tenantDomainDns(kind),
          };
    const domainQ = useQuery({
        queryKey: ['tenant-domain', scope, tenantId],
        queryFn: src.get,
        retry: false,
    });

    const [domainInput, setDomainInput] = useState('');
    const [copied, setCopied] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

    // Rehidratar el input cuando llega (o cambia) el estado del dominio.
    useEffect(() => {
        if (domainQ.data) setDomainInput(domainQ.data.pending?.domain ?? domainQ.data.domain ?? '');
    }, [domainQ.data]);

    const invalidate = (): void => {
        void qc.invalidateQueries({ queryKey: ['tenant-domain', scope, tenantId] });
        // El reporte DNS quedó atado al dominio anterior: se descarta.
        qc.removeQueries({ queryKey: ['tenant-domain-dns', scope, tenantId] });
        onChanged?.();
    };

    const save = useMutation({
        mutationFn: (domain: string) => src.set(domain),
        onSuccess: () => {
            setNotice({
                kind: 'ok',
                text: 'Dominio pedido. Crea los dos registros DNS de abajo y toca «Verificar propiedad»: hasta entonces el dominio no se usa.',
            });
            invalidate();
        },
        onError: (e) => setNotice({ kind: 'err', text: saveErrorText(e) }),
    });

    const clear = useMutation({
        mutationFn: () => src.clear(),
        onSuccess: () => {
            setDomainInput('');
            setNotice({
                kind: 'ok',
                text: shop
                    ? 'Dominio quitado: la tienda sigue abriendo por la dirección de la plataforma (que no aparece en Google).'
                    : isPortal
                      ? 'Dominio quitado: los enlaces del portal vuelven a salir por el dominio del equipo o el de la plataforma.'
                      : 'Dominio quitado: la app vuelve a las URLs de la plataforma.',
            });
            invalidate();
        },
        onError: (e) =>
            setNotice({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo quitar el dominio.' }),
    });

    // SEC-32 (v0.1.228): el dominio pedido se activa recién cuando aparece el
    // TXT con el código de esta empresa (prueba de que el dominio es suyo).
    const verify = useMutation({
        mutationFn: () => src.verify(),
        onSuccess: (r) => {
            if (r.verified) {
                setNotice({ kind: 'ok', text: `¡Listo! ${r.domain.domain} quedó verificado y activo.` });
            } else if (r.status === 'unknown') {
                setNotice({ kind: 'err', text: 'El DNS no respondió. Prueba de nuevo en un momento.' });
            } else if (r.status === 'mismatch') {
                setNotice({
                    kind: 'err',
                    text: 'Encontramos un registro de verificación pero con otro código: revisa que el valor sea exactamente el de abajo.',
                });
            } else {
                setNotice({
                    kind: 'err',
                    text: 'Todavía no aparece el registro TXT. Los cambios de DNS pueden tardar unos minutos (a veces horas) en propagarse.',
                });
            }
            invalidate();
        },
        onError: (e) => setNotice({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo verificar.' }),
    });

    const dnsQ = useQuery({
        queryKey: ['tenant-domain-dns', scope, tenantId],
        queryFn: src.dns,
        enabled: false,
        retry: false,
    });

    const handleCopy = async (key: string, text: string): Promise<void> => {
        try {
            await copyText(text);
            setCopied(key);
            setTimeout(() => setCopied(null), 1500);
        } catch {
            /* clipboard bloqueado — no-op */
        }
    };

    // 403 o error de red → ocultar la card (mismo patrón que el panel SMTP).
    if (loadFailed(domainQ) || !domainQ.data) return null;

    const d = domainQ.data;
    const busy = save.isPending || clear.isPending || verify.isPending;
    // El dominio sobre el que se trabaja: el pedido (pendiente) o el activo.
    const shownDomain = d.pending?.domain ?? d.domain;

    const submit = (e: React.FormEvent): void => {
        e.preventDefault();
        // Validación client-side con el MISMO schema compartido del backend
        // (evita el round-trip para hostnames malformados).
        const parsed = customDomainInputSchema.safeParse({ domain: domainInput });
        if (!parsed.success) {
            setNotice({ kind: 'err', text: 'Dominio inválido (ej. crm.tuempresa.com).' });
            return;
        }
        save.mutate(parsed.data.domain);
    };

    const report = dnsQ.data;
    const dnsError = dnsQ.isError
        ? dnsQ.error instanceof CloudApiError && dnsQ.error.code === 'domain_not_configured'
            ? 'Guarda primero un dominio propio.'
            : dnsQ.error instanceof Error
              ? dnsQ.error.message
              : 'No se pudo verificar el DNS.'
        : null;
    const dnsMeta = report ? DNS_STATUS_META[report.status] : null;

    return (
        <Card
            data-tour={shop ? 'shop-domain-card' : isPortal ? 'branding-portal-domain' : 'branding-domain'}
            data-testid={shop ? 'shop-domain-card' : undefined}
            // En el editor de la tienda va dentro de un panel que ya lo explica: sin cabecera ni borde.
            className={shop ? 'imcrm-border-0 imcrm-bg-transparent imcrm-shadow-none' : undefined}
        >
            {!shop && (
            <CardHeader>
                <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                    <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                        {isPortal ? (
                            <UsersRound className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        ) : (
                            <Globe className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        )}
                    </span>
                    <div>
                        <CardTitle>{isPortal ? 'Dominio del portal de clientes' : 'Dominio personalizado'}</CardTitle>
                        <CardDescription>
                            {isPortal
                                ? 'Un dominio aparte para tus clientes (por ejemplo clientes.tuempresa.com). Abre directo su portal con tu logo, tus colores y tu nombre, y los enlaces de acceso que reciben salen por ahí. Nunca ven la pantalla de tu equipo.'
                                : 'Accede a la app por tu propio dominio: tu equipo entra por tu URL y ve tu marca desde el login.'}
                        </CardDescription>
                    </div>
                </div>
            </CardHeader>
            )}
            <CardContent className={shop ? 'imcrm-space-y-4 imcrm-p-0' : 'imcrm-space-y-4 imcrm-pt-0'}>
                {/* Subdominio automático de la plataforma (si el operador lo habilitó). */}
                {!isPortal && !shop && d.base_domain && d.subdomain && (
                    <div className="imcrm-space-y-1 imcrm-rounded-md imcrm-bg-muted/60 imcrm-p-3">
                        <div className="imcrm-text-sm imcrm-font-medium">Subdominio incluido</div>
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            Tu workspace ya tiene acceso automático por este subdominio — no requiere
                            ninguna configuración.
                        </p>
                        <div className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                            <a
                                href={`https://${d.subdomain}`}
                                target="_blank"
                                rel="noreferrer"
                                className="imcrm-min-w-0 imcrm-break-all imcrm-font-mono imcrm-text-xs imcrm-text-primary hover:imcrm-underline"
                            >
                                https://{d.subdomain}
                            </a>
                            <CopyButton
                                copied={copied === 'subdomain'}
                                onCopy={() => void handleCopy('subdomain', `https://${d.subdomain}`)}
                            />
                        </div>
                    </div>
                )}

                {/* Dominio propio de la empresa. */}
                <form onSubmit={submit} className="imcrm-space-y-2">
                    <label className="imcrm-block imcrm-space-y-1">
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">
                            {shop ? 'Dominio para la tienda' : isPortal ? 'Dominio para tus clientes' : 'Dominio propio'}
                        </span>
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                            <Input
                                value={domainInput}
                                onChange={(e) => setDomainInput(e.target.value)}
                                placeholder={shop ? 'tienda.tuempresa.com' : isPortal ? 'clientes.tuempresa.com' : 'crm.tuempresa.com'}
                                spellCheck={false}
                                autoComplete="off"
                                className="imcrm-max-w-xs imcrm-font-mono"
                            />
                            <Button type="submit" size="sm" disabled={busy || domainInput.trim().length === 0}>
                                {save.isPending ? 'Guardando…' : 'Guardar'}
                            </Button>
                            {(d.domain || d.pending) && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="imcrm-text-muted-foreground"
                                    disabled={busy}
                                    onClick={() => clear.mutate()}
                                >
                                    {clear.isPending ? 'Quitando…' : 'Quitar dominio'}
                                </Button>
                            )}
                        </div>
                    </label>
                </form>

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

                {d.domain && (
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        Dominio activo:{' '}
                        <span className="imcrm-font-mono imcrm-text-foreground">{d.domain}</span>
                        {d.pending && d.pending.domain !== d.domain && ' (sigue activo hasta que verifiques el nuevo)'}
                    </p>
                )}

                {/* Prueba de propiedad (TXT) del dominio pedido. */}
                {d.pending && (
                    <section className="imcrm-space-y-3 imcrm-border-t imcrm-border-border imcrm-pt-4">
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2">
                            <div>
                                <h4 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-font-medium">
                                    1. Verifica que el dominio es tuyo
                                    <Badge dot variant="warning">
                                        Pendiente
                                    </Badge>
                                </h4>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                    Crea este registro TXT en el DNS de{' '}
                                    <span className="imcrm-font-medium imcrm-text-foreground">{d.pending.domain}</span>.
                                    Hasta que lo veamos, el dominio no se usa (así nadie puede tomar el dominio de otra
                                    empresa).
                                </p>
                            </div>
                            <Button
                                type="button"
                                size="sm"
                                data-testid={shop ? 'shop-domain-verify' : isPortal ? 'portal-domain-verify' : 'domain-verify'}
                                onClick={() => verify.mutate()}
                                disabled={busy}
                            >
                                {verify.isPending ? 'Verificando…' : 'Verificar propiedad'}
                            </Button>
                        </div>
                        <div className="imcrm-space-y-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3">
                            <Badge variant="outline">TXT</Badge>
                            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-2 sm:imcrm-grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                                <div className="imcrm-min-w-0 imcrm-text-sm">
                                    <div className="imcrm-text-xs imcrm-text-muted-foreground">Nombre</div>
                                    <div className="imcrm-flex imcrm-items-start imcrm-gap-1.5">
                                        <code className="imcrm-min-w-0 imcrm-flex-1 imcrm-break-all imcrm-font-mono imcrm-text-xs">
                                            {d.pending.txt_name}
                                        </code>
                                        <CopyButton
                                            copied={copied === 'txt-name'}
                                            onCopy={() => void handleCopy('txt-name', d.pending!.txt_name)}
                                        />
                                    </div>
                                </div>
                                <div className="imcrm-min-w-0 imcrm-text-sm">
                                    <div className="imcrm-text-xs imcrm-text-muted-foreground">Valor</div>
                                    <div className="imcrm-flex imcrm-items-start imcrm-gap-1.5">
                                        <code
                                            data-testid={shop ? 'shop-domain-txt-value' : isPortal ? 'portal-domain-txt-value' : 'domain-txt-value'}
                                            className="imcrm-min-w-0 imcrm-flex-1 imcrm-break-all imcrm-rounded imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5 imcrm-font-mono imcrm-text-xs"
                                        >
                                            {d.pending.txt_value}
                                        </code>
                                        <CopyButton
                                            copied={copied === 'txt-value'}
                                            onCopy={() => void handleCopy('txt-value', d.pending!.txt_value)}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>
                )}

                {/* Instrucciones + verificación del apuntamiento DNS. */}
                {shownDomain && (
                    <section className="imcrm-space-y-3 imcrm-border-t imcrm-border-border imcrm-pt-4">
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2">
                            <div>
                                <h4 className="imcrm-text-sm imcrm-font-medium">
                                    {d.pending ? '2. Apunta el dominio a la plataforma' : 'Registro DNS'}
                                </h4>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                    Crea este registro en el DNS de tu dominio para que{' '}
                                    <span className="imcrm-font-medium imcrm-text-foreground">{shownDomain}</span>{' '}
                                    apunte a la plataforma.
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void dnsQ.refetch()}
                                disabled={dnsQ.isFetching}
                            >
                                {dnsQ.isFetching ? 'Verificando…' : 'Comprobar apuntamiento'}
                            </Button>
                        </div>

                        {dnsError && (
                            <div className="imcrm-rounded-md imcrm-bg-rose-100 imcrm-p-2 imcrm-text-sm imcrm-text-rose-800">
                                {dnsError}
                            </div>
                        )}

                        <div className="imcrm-space-y-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-p-3">
                            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                                <Badge variant="outline">{report?.type ?? 'CNAME'}</Badge>
                                {report && dnsMeta && (
                                    <Badge dot variant={dnsMeta.variant}>
                                        {dnsMeta.label}
                                    </Badge>
                                )}
                            </div>
                            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-2 sm:imcrm-grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                                <div className="imcrm-min-w-0 imcrm-text-sm">
                                    <div className="imcrm-text-xs imcrm-text-muted-foreground">Host</div>
                                    <code className="imcrm-break-all imcrm-font-mono imcrm-text-xs">{shownDomain}</code>
                                </div>
                                <div className="imcrm-min-w-0 imcrm-text-sm">
                                    <div className="imcrm-text-xs imcrm-text-muted-foreground">Valor</div>
                                    <div className="imcrm-flex imcrm-items-start imcrm-gap-1.5">
                                        <code className="imcrm-min-w-0 imcrm-flex-1 imcrm-break-all imcrm-rounded imcrm-bg-muted imcrm-px-1.5 imcrm-py-0.5 imcrm-font-mono imcrm-text-xs">
                                            {d.target}
                                        </code>
                                        <CopyButton
                                            copied={copied === 'target'}
                                            onCopy={() => void handleCopy('target', d.target)}
                                        />
                                    </div>
                                </div>
                            </div>
                            {report?.serving === 'ok' && (
                                <p className="imcrm-text-xs imcrm-text-emerald-700 dark:imcrm-text-emerald-400">
                                    {shop
                                        ? 'El dominio responde: tu tienda ya abre aquí y los enlaces de los pedidos salen por este dominio.'
                                        : isPortal
                                          ? 'El dominio responde: tus clientes ya entran por aquí y los enlaces de acceso salen por este dominio.'
                                          : 'El dominio responde: tu equipo ya puede entrar por aquí.'}
                                </p>
                            )}
                            {report?.serving === 'no' && (
                                <p className="imcrm-rounded-md imcrm-bg-amber-50 imcrm-p-2 imcrm-text-xs imcrm-text-amber-900 dark:imcrm-bg-amber-950/40 dark:imcrm-text-amber-200">
                                    El dominio todavía no responde con un certificado válido. Si el registro de arriba ya
                                    está bien, falta que el administrador de la plataforma lo habilite en el servidor.
                                    Mientras tanto los enlaces siguen saliendo por la dirección de siempre, así nadie
                                    queda afuera.
                                </p>
                            )}
                            {report && (report.status === 'partial' || report.status === 'ok') && report.current && (
                                <p className="imcrm-break-all imcrm-text-xs imcrm-text-muted-foreground">
                                    Encontrado: <code className="imcrm-font-mono">{report.current}</code>
                                </p>
                            )}
                            <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                Para un dominio raíz (apex, ej. <code className="imcrm-font-mono">tuempresa.com</code>)
                                tu proveedor puede no aceptar CNAME: usa un registro A hacia la IP de la
                                plataforma (o el alias/ANAME que ofrezca tu DNS).
                            </p>
                        </div>
                    </section>
                )}
            </CardContent>
        </Card>
    );
}

/** Botón "copiar" chico con feedback (mismo patrón que el panel SMTP). */
function CopyButton({ copied, onCopy }: { copied: boolean; onCopy: () => void }): JSX.Element {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className="imcrm-h-6 imcrm-shrink-0 imcrm-px-1.5"
            onClick={onCopy}
            title="Copiar"
        >
            {copied ? (
                <>
                    <Check className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    <span className="imcrm-ml-1 imcrm-text-xs">Copiado</span>
                </>
            ) : (
                <Copy className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
            )}
        </Button>
    );
}
