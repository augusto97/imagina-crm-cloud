import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { daysLeft, signupAttributionLabel, signupSourceKey } from '@imagina-base/shared';
import {
    Archive,
    ArchiveRestore,
    Building2,
    CalendarClock,
    ChevronDown,
    ChevronRight,
    Database,
    Loader2,
    LogIn,
    MoreHorizontal,
    Plus,
    Save,
    Search,
    Trash2,
    Users,
    Zap,
} from 'lucide-react';
import {
    BILLING_STATUSES,
    type BillingStatus,
    type Plan,
    type PlatformTenant,
    type PlatformTenantDetail,
} from '@imagina-base/shared';

import { MemberInviteForm, MemberRow } from '@/cloud/components/MemberControls';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Sheet,
    SheetBody,
    SheetCloseButton,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import {
    useAddTenantMember,
    useCreateTenant,
    useDeleteTenant,
    useImpersonate,
    useRemoveTenantMember,
    useResendTenantInvite,
    useUpdateTenantMember,
    usePlatformPlans,
    usePlatformTenants,
    useTenantDetail,
    useUpdateTenant,
} from '@/hooks/usePlatform';
import { ApiError } from '@/lib/api';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';

import { formatDate, formatNumber } from '@/lib/tenantFormat';
import { parseUtcDate } from '@/lib/utcDate';
import { TenantShopsSection } from './TenantShopsSection';
import { TenantUsageSection } from './TenantUsageSection';
import { TenantAgencySection } from './TenantAgencySection';
const STATUS_LABEL: Record<BillingStatus, string> = {
    trialing: __('En prueba'),
    active: __('Activa'),
    past_due: __('Impaga'),
    canceled: __('Cancelada'),
};
/** Dot de estado (tokens semánticos, no colores sueltos). */
const STATUS_DOT: Record<BillingStatus, string> = {
    trialing: 'imcrm-bg-info',
    active: 'imcrm-bg-success',
    past_due: 'imcrm-bg-warning',
    canceled: 'imcrm-bg-destructive',
};
const STATUS_BADGE: Record<BillingStatus, 'info' | 'success' | 'warning' | 'destructive'> = {
    trialing: 'info',
    active: 'success',
    past_due: 'warning',
    canceled: 'destructive',
};
const fmtLimit = (v: number | null): string => (v === null ? '∞' : formatNumber(v));
/** Bytes → MB con 1 decimal (para comparar/mostrar contra `max_storage_mb`). */
const formatMb = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 10) / 10;

/** Confirmación de borrado por texto (escribir el nombre). Devuelve si procede. */
function confirmDeleteByName(name: string): boolean | null {
    const typed = window.prompt(
        `${__('Esto borra la empresa y TODOS sus datos (irreversible). Escribe el nombre para confirmar:')}\n\n${name}`,
    );
    if (typed === null) return null;
    return typed.trim() === name;
}

/**
 * Select "quiet" estilo Linear: en reposo parece un valor de la tabla (sin
 * borde); al hover aparece el borde. El dot opcional adelante da el color de
 * estado. Mucho menos ruidoso que un <select> nativo por celda.
 */
function QuietSelect({
    value,
    options,
    dotClass,
    disabled,
    ariaLabel,
    onChange,
}: {
    value: string;
    options: Array<{ value: string; label: string }>;
    dotClass?: string;
    disabled?: boolean;
    ariaLabel: string;
    onChange: (value: string) => void;
}): JSX.Element {
    return (
        <span className="imcrm-group/qs imcrm-relative imcrm-inline-flex imcrm-h-8 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-border imcrm-border-transparent imcrm-pl-2 imcrm-pr-1 imcrm-transition-colors hover:imcrm-border-input hover:imcrm-bg-background">
            {dotClass !== undefined && (
                <span aria-hidden className={cn('imcrm-h-2 imcrm-w-2 imcrm-shrink-0 imcrm-rounded-full', dotClass)} />
            )}
            <select
                className="imcrm-cursor-pointer imcrm-bg-transparent imcrm-bg-none imcrm-pr-4 imcrm-text-sm imcrm-text-foreground focus:imcrm-outline-none disabled:imcrm-cursor-default"
                value={value}
                disabled={disabled}
                aria-label={ariaLabel}
                onChange={(e) => onChange(e.target.value)}
            >
                {options.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                ))}
            </select>
            <ChevronDown
                aria-hidden
                className="imcrm-pointer-events-none imcrm-absolute imcrm-right-1 imcrm-h-3 imcrm-w-3 imcrm-text-muted-foreground imcrm-opacity-50 imcrm-transition-opacity group-hover/qs:imcrm-opacity-100"
            />
        </span>
    );
}

/** Grilla de empresas + alta en un paso + detalle en panel lateral (ADR-S15). */
export function PlatformTenantsCard(): JSX.Element {
    const [showArchived, setShowArchived] = useState(false);
    const [search, setSearchState] = useState('');
    // v0.1.115 — la búsqueda y el paginado son SERVER-SIDE: el endpoint ya no
    // trae todas las empresas. El debounce evita una query por tecla.
    const [debouncedSearch, setDebouncedSearch] = useState('');
    useEffect(() => {
        const t = window.setTimeout(() => setDebouncedSearch(search), 300);
        return () => window.clearTimeout(t);
    }, [search]);
    const [page, setPage] = useState(0);
    const PAGE_SIZE = 50;
    const tenants = usePlatformTenants({
        includeArchived: showArchived,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        search: debouncedSearch,
    });
    const plans = usePlatformPlans();
    const update = useUpdateTenant();
    const del = useDeleteTenant();
    const [sheetId, setSheetId] = useState<number | null>(null);
    // v0.1.437 — `?tenant=<id>` abre la ficha de esa empresa (lo usa Plataforma → Uso).
    const [params, setParams] = useSearchParams();
    const deepTenant = Number(params.get('tenant'));
    useEffect(() => {
        if (Number.isInteger(deepTenant) && deepTenant > 0) setSheetId(deepTenant);
    }, [deepTenant]);
    const closeSheet = (): void => {
        setSheetId(null);
        if (params.has('tenant')) {
            const next = new URLSearchParams(params);
            next.delete('tenant');
            setParams(next, { replace: true });
        }
    };
    const [showNew, setShowNew] = useState(false);
    const [rowError, setRowError] = useState<string | null>(null);
    const setSearch = (v: string): void => {
        setSearchState(v);
        setPage(0); // una búsqueda nueva arranca en la primera página
    };

    const filtered = tenants.data?.data ?? [];
    const total = tenants.data?.total ?? 0;

    const setPlan = (t: PlatformTenant, plan: Plan): void => {
        if (plan !== t.plan) update.mutate({ id: t.id, input: { plan } });
    };
    const setStatus = (t: PlatformTenant, status: BillingStatus): void => {
        if (status !== t.status) update.mutate({ id: t.id, input: { status } });
    };

    const removeTenant = async (t: PlatformTenant): Promise<void> => {
        const ok = confirmDeleteByName(t.name);
        if (ok === null) return;
        if (!ok) {
            setRowError(__('El nombre no coincide; no se borró nada.'));
            return;
        }
        setRowError(null);
        try {
            await del.mutateAsync(t.id);
            if (sheetId === t.id) setSheetId(null);
        } catch (err) {
            setRowError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    return (
        <Card>
            <CardHeader>
                {/* v0.1.286 — en el celular se APILA (título y descripción a lo
                    ancho, controles debajo): en fila, la descripción quedaba de
                    una palabra por renglón y «Ver archivadas» pisaba el título. */}
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-3 sm:imcrm-flex-row sm:imcrm-items-start sm:imcrm-justify-between">
                    <div className="imcrm-flex imcrm-min-w-0 imcrm-items-start imcrm-gap-3 sm:imcrm-flex-1">
                        <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                            <Building2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        </span>
                        <div className="imcrm-min-w-0">
                            <CardTitle>{__('Empresas')}</CardTitle>
                            <CardDescription>
                                {__('Cada fila es una empresa. Cambiar el estado a "Impaga/Cancelada" deja la cuenta en solo-lectura (los datos nunca se secuestran).')}
                            </CardDescription>
                        </div>
                    </div>
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-3 sm:imcrm-shrink-0">
                        <label className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-whitespace-nowrap imcrm-text-xs imcrm-text-muted-foreground">
                            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                            {__('Ver archivadas')}
                        </label>
                        <Button variant={showNew ? 'secondary' : 'default'} size="sm" className="imcrm-gap-1.5" onClick={() => setShowNew((v) => !v)}>
                            <Plus className="imcrm-h-4 imcrm-w-4" />
                            {__('Nueva empresa')}
                        </Button>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="imcrm-flex imcrm-flex-col imcrm-gap-4">
                {showNew && <NewTenantForm onDone={() => setShowNew(false)} />}

                {!tenants.isLoading && !loadFailed(tenants) && (
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2.5">
                        <div className="imcrm-relative imcrm-w-full imcrm-max-w-sm">
                            <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-2.5 imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={__('Buscar por nombre, slug o email del admin…')}
                                className="imcrm-h-9 imcrm-pl-8"
                            />
                        </div>
                        <span className="imcrm-whitespace-nowrap imcrm-text-xs imcrm-text-muted-foreground imcrm-tabular-nums">
                            {filtered.length} / {total}
                        </span>
                    </div>
                )}

                {tenants.isLoading ? (
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-6 imcrm-text-sm imcrm-text-muted-foreground">
                        <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                        {__('Cargando empresas…')}
                    </div>
                ) : loadFailed(tenants) ? (
                    <p className="imcrm-py-6 imcrm-text-sm imcrm-text-destructive">{__('No se pudieron cargar las empresas.')}</p>
                ) : (
                    <div className="imcrm-overflow-x-auto">
                        <table className="imcrm-w-full imcrm-border-collapse imcrm-text-sm">
                            <thead>
                                <tr className="imcrm-border-b imcrm-border-border imcrm-text-left imcrm-text-xs imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                                    <th className="imcrm-py-2 imcrm-pr-3 imcrm-font-medium">{__('Empresa')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium">{__('Admin')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium">{__('Plan')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium">{__('Estado')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Uso')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium">{__('Alta')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium"><span className="imcrm-sr-only">{__('Acciones')}</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map((t) => (
                                    <tr key={t.id} className={cn('imcrm-border-b imcrm-border-border/60 imcrm-transition-colors hover:imcrm-bg-muted/30', t.archived && 'imcrm-opacity-70')}>
                                        <td className="imcrm-py-2.5 imcrm-pr-3">
                                            <div className="imcrm-flex imcrm-items-center imcrm-gap-2.5">
                                                <Avatar name={t.name} />
                                                <div className="imcrm-min-w-0">
                                                    <div className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSheetId(t.id)}
                                                            className="imcrm-truncate imcrm-font-medium imcrm-text-foreground hover:imcrm-text-primary hover:imcrm-underline"
                                                        >
                                                            {t.name}
                                                        </button>
                                                        {t.archived && (
                                                            <Badge variant="secondary" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]">
                                                                <Archive className="imcrm-h-2.5 imcrm-w-2.5" /> {__('Archivada')}
                                                            </Badge>
                                                        )}
                                                        {/* v0.1.449 (ADR-S108) — agencias y sus clientes. */}
                                                        {t.is_agency && (
                                                            <Badge variant="info" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]" data-testid="tenant-badge-agency">
                                                                {__('Agencia')}
                                                                {(t.agency_clients ?? 0) > 0 ? ` · ${t.agency_clients}` : ''}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <div className="imcrm-truncate imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">
                                                        {t.slug}
                                                        {t.agency && <span className="imcrm-font-sans">{` · ${__('cliente de')} ${t.agency.name}`}</span>}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-muted-foreground">
                                            {t.owner ? t.owner.email : <span className="imcrm-italic imcrm-opacity-70">{__('sin admin')}</span>}
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5">
                                            <QuietSelect
                                                value={t.plan}
                                                disabled={update.isPending}
                                                ariaLabel={`${__('Plan de')} ${t.name}`}
                                                onChange={(v) => setPlan(t, v as Plan)}
                                                options={[
                                                    ...(plans.data ?? []).map((p) => ({ value: p.slug, label: p.name })),
                                                    ...((plans.data ?? []).some((p) => p.slug === t.plan)
                                                        ? []
                                                        : [{ value: t.plan, label: t.plan }]),
                                                ]}
                                            />
                                            <AccessLine t={t} />
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5">
                                            <QuietSelect
                                                value={t.status}
                                                disabled={update.isPending}
                                                dotClass={STATUS_DOT[t.status]}
                                                ariaLabel={`${__('Estado de')} ${t.name}`}
                                                onChange={(v) => setStatus(t, v as BillingStatus)}
                                                options={BILLING_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
                                            />
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5">
                                            <div
                                                className="imcrm-flex imcrm-items-center imcrm-justify-end imcrm-gap-3 imcrm-tabular-nums imcrm-text-muted-foreground"
                                                title={__('Registros · Usuarios · Automatizaciones')}
                                            >
                                                <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1"><Database className="imcrm-h-3 imcrm-w-3 imcrm-opacity-60" aria-hidden />{formatNumber(t.usage.records)}</span>
                                                <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1"><Users className="imcrm-h-3 imcrm-w-3 imcrm-opacity-60" aria-hidden />{t.usage.users}</span>
                                                <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1"><Zap className="imcrm-h-3 imcrm-w-3 imcrm-opacity-60" aria-hidden />{t.usage.automations}</span>
                                            </div>
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-xs imcrm-text-muted-foreground imcrm-whitespace-nowrap">
                                            {formatDate(parseUtcDate(t.created_at))}
                                            {/* v0.1.331 — de dónde vino el alta (registro público). */}
                                            {t.signup_source && (
                                                <span
                                                    className="imcrm-mt-0.5 imcrm-block imcrm-max-w-[160px] imcrm-truncate imcrm-text-[11px]"
                                                    title={signupAttributionLabel(t.signup_source)}
                                                    data-testid="tenant-signup-source"
                                                >
                                                    {__('Desde')} {signupSourceKey(t.signup_source)}
                                                </span>
                                            )}
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right">
                                            <div className="imcrm-flex imcrm-items-center imcrm-justify-end imcrm-gap-1">
                                                {t.archived && (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="imcrm-gap-1.5"
                                                        disabled={update.isPending}
                                                        onClick={() => update.mutate({ id: t.id, input: { archived: false } })}
                                                        aria-label={`${__('Desarchivar')} ${t.name}`}
                                                    >
                                                        <ArchiveRestore className="imcrm-h-3.5 imcrm-w-3.5" />
                                                        {__('Desarchivar')}
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="imcrm-gap-1"
                                                    onClick={() => setSheetId(t.id)}
                                                    aria-label={`${__('Detalle de')} ${t.name}`}
                                                >
                                                    <ChevronRight className="imcrm-h-4 imcrm-w-4" />
                                                    {__('Detalle')}
                                                </Button>
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button variant="ghost" size="sm" aria-label={`${__('Acciones de')} ${t.name}`}>
                                                            <MoreHorizontal className="imcrm-h-4 imcrm-w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end">
                                                        {t.archived ? (
                                                            <DropdownMenuItem onSelect={() => update.mutate({ id: t.id, input: { archived: false } })}>
                                                                <ArchiveRestore className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Desarchivar')}
                                                            </DropdownMenuItem>
                                                        ) : (
                                                            <DropdownMenuItem onSelect={() => update.mutate({ id: t.id, input: { archived: true } })}>
                                                                <Archive className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Archivar')}
                                                            </DropdownMenuItem>
                                                        )}
                                                        <DropdownMenuSeparator />
                                                        <DropdownMenuItem
                                                            className="imcrm-text-destructive focus:imcrm-text-destructive"
                                                            onSelect={() => {
                                                                // El prompt es síncrono; diferir para no romper el cierre del menú.
                                                                setTimeout(() => void removeTenant(t), 0);
                                                            }}
                                                        >
                                                            <Trash2 className="imcrm-mr-2 imcrm-h-4 imcrm-w-4" /> {__('Borrar…')}
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                {/* Paginación server-side (v0.1.115). */}
                {total > PAGE_SIZE && (
                    <div className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-pt-1">
                        <span className="imcrm-text-xs imcrm-text-muted-foreground imcrm-tabular-nums">
                            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} {__('de')} {total}
                        </span>
                        <div className="imcrm-flex imcrm-gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={page === 0 || tenants.isFetching}
                                onClick={() => setPage((p) => Math.max(0, p - 1))}
                            >
                                {__('Anterior')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={(page + 1) * PAGE_SIZE >= total || tenants.isFetching}
                                onClick={() => setPage((p) => p + 1)}
                            >
                                {__('Siguiente')}
                            </Button>
                        </div>
                    </div>
                )}
                {update.isError && (
                    <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudo aplicar el cambio.')}</p>
                )}
                {rowError !== null && <p className="imcrm-text-sm imcrm-text-destructive">{rowError}</p>}
            </CardContent>

            <TenantSheet id={sheetId} onClose={closeSheet} />
        </Card>
    );
}

function NewTenantForm({ onDone }: { onDone: () => void }): JSX.Element {
    const create = useCreateTenant();
    const plans = usePlatformPlans();
    const [ws, setWs] = useState('');
    const [email, setEmail] = useState('');
    const [name, setName] = useState('');
    const [plan, setPlan] = useState('trial');
    const [error, setError] = useState<string | null>(null);
    const [ok, setOk] = useState<string | null>(null);

    const submit = async (e: React.FormEvent): Promise<void> => {
        e.preventDefault();
        setError(null);
        setOk(null);
        try {
            const t = await create.mutateAsync({ workspace_name: ws.trim(), admin_email: email.trim(), admin_name: name.trim(), plan });
            setWs('');
            setEmail('');
            setName('');
            setOk(`${__('Empresa creada:')} ${t.name} · ${__('admin')} ${email.trim()}`);
            onDone();
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    return (
        <form onSubmit={submit} className="imcrm-flex imcrm-flex-col imcrm-gap-3 imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-muted/30 imcrm-p-3">
            <span className="imcrm-text-sm imcrm-font-medium">{__('Alta de empresa + admin')}</span>
            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-3 md:imcrm-grid-cols-4">
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label htmlFor="nt-ws" className="imcrm-text-xs">{__('Empresa')}</Label>
                    <Input id="nt-ws" required value={ws} onChange={(e) => setWs(e.target.value)} placeholder={__('Acme S.A.')} />
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label htmlFor="nt-email" className="imcrm-text-xs">{__('Email del admin')}</Label>
                    <Input id="nt-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@acme.com" />
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label htmlFor="nt-name" className="imcrm-text-xs">{__('Nombre del admin')}</Label>
                    <Input id="nt-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={__('Nombre y apellido')} />
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                    <Label htmlFor="nt-plan" className="imcrm-text-xs">{__('Plan')}</Label>
                    <select id="nt-plan" className="imcrm-h-9 imcrm-rounded-md imcrm-border imcrm-border-input imcrm-bg-background imcrm-px-2 imcrm-text-sm" value={plan} onChange={(e) => setPlan(e.target.value)}>
                        {(plans.data ?? []).map((p) => (
                            <option key={p.slug} value={p.slug}>{p.name}</option>
                        ))}
                    </select>
                </div>
            </div>
            {error !== null && <p className="imcrm-text-sm imcrm-text-destructive">{error}</p>}
            {ok !== null && <p className="imcrm-text-sm imcrm-text-success">{ok}</p>}
            <div className="imcrm-flex imcrm-justify-end">
                <Button type="submit" disabled={create.isPending} className="imcrm-gap-2">
                    {create.isPending ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <Plus className="imcrm-h-4 imcrm-w-4" />}
                    {__('Crear empresa')}
                </Button>
            </div>
        </form>
    );
}

/** Mini-barra de uso vs. límite del panel (misma semántica que Ajustes). */
function UsageRow({ label, used, limit, suffix = '' }: { label: string; used: number; limit: number | null; suffix?: string }): JSX.Element {
    const pct = limit === null ? 0 : Math.min(100, (used / limit) * 100);
    const fill = pct >= 90 ? 'imcrm-bg-destructive' : pct >= 75 ? 'imcrm-bg-warning' : 'imcrm-bg-primary';
    return (
        <div className="imcrm-space-y-1">
            <div className="imcrm-flex imcrm-items-baseline imcrm-justify-between imcrm-text-sm">
                <span>{label}</span>
                <span className="imcrm-tabular-nums imcrm-text-xs imcrm-text-muted-foreground">
                    <span className="imcrm-font-semibold imcrm-text-foreground">{formatNumber(used)}{suffix}</span> / {fmtLimit(limit)}{limit === null ? '' : suffix}
                </span>
            </div>
            <div className="imcrm-h-1.5 imcrm-overflow-hidden imcrm-rounded-full imcrm-bg-muted">
                {limit !== null && (
                    <div className={cn('imcrm-h-full imcrm-rounded-full', fill)} style={{ width: `${Math.max(pct, used > 0 ? 2 : 0)}%` }} />
                )}
            </div>
        </div>
    );
}

/**
 * Panel lateral de la empresa: identidad + gestión (renombrar, suscripción
 * 'paga hasta'), miembros con impersonación, uso vs. límites y las acciones
 * de archivo/borrado en el footer. Reemplaza a la vieja fila expandible.
 */
function TenantSheet({ id, onClose }: { id: number | null; onClose: () => void }): JSX.Element {
    const open = id !== null;
    const detail = useTenantDetail(id);
    const update = useUpdateTenant();
    const del = useDeleteTenant();
    const impersonate = useImpersonate();
    const confirm = useConfirm();
    const [name, setName] = useState('');
    // <input type="date"> quiere YYYY-MM-DD; el backend guarda ISO completo.
    const [until, setUntil] = useState('');
    // v0.1.338 — fin de la prueba (YYYY-MM-DD; vacío = no vence).
    const [trialEnd, setTrialEnd] = useState('');
    const [error, setError] = useState<string | null>(null);

    const t = detail.data?.tenant;

    useEffect(() => {
        setName(t?.name ?? '');
        setUntil(t?.subscription_ends_at ? t.subscription_ends_at.slice(0, 10) : '');
        setTrialEnd(t?.trial_ends_at ? t.trial_ends_at.slice(0, 10) : '');
        setError(null);
    }, [t]);

    const saveTrialEnd = (value: string): void => {
        // Fin de ese día en UTC; vacío = la prueba no vence.
        const iso = value ? new Date(`${value}T23:59:59.000Z`).toISOString() : null;
        void run({ trial_ends_at: iso });
    };
    const extendTrial = (days: number): void => {
        // Desde lo que quede de la prueba (o desde hoy si ya terminó).
        const base = Math.max(Date.now(), t?.trial_ends_at ? new Date(t.trial_ends_at).getTime() : 0);
        const next = new Date(base + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        setTrialEnd(next);
        saveTrialEnd(next);
    };

    const run = async (input: Parameters<typeof update.mutateAsync>[0]['input']): Promise<void> => {
        if (id === null) return;
        setError(null);
        try {
            await update.mutateAsync({ id, input });
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    const saveSubscription = (): void => {
        // Suscripción manual: activa + fecha (fin de ese día, UTC). Vacío = sin vencimiento.
        const iso = until ? new Date(`${until}T23:59:59.000Z`).toISOString() : null;
        void run({ status: 'active', subscription_ends_at: iso });
    };

    const remove = async (): Promise<void> => {
        if (!t || id === null) return;
        const ok = confirmDeleteByName(t.name);
        if (ok === null) return;
        if (!ok) {
            setError(__('El nombre no coincide; no se borró nada.'));
            return;
        }
        try {
            await del.mutateAsync(id);
            onClose();
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    const doImpersonate = async (userId: number, who: string): Promise<void> => {
        const ok = await confirm({
            title: `${__('¿Entrar como')} ${who}?`,
            description: __('Se abrirá una sesión de soporte (queda auditada). Al cerrar sesión vuelves a la tuya.'),
            confirmLabel: __('Entrar como esta persona'),
        });
        if (ok) impersonate.mutate(userId);
    };

    const busy = update.isPending || del.isPending;

    return (
        <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
            <SheetContent aria-describedby={undefined}>
                <SheetHeader>
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-3">
                        {t && <Avatar name={t.name} />}
                        <div className="imcrm-min-w-0 imcrm-flex-1">
                            <SheetTitle className="imcrm-truncate">{t?.name ?? __('Empresa')}</SheetTitle>
                            {t && (
                                <div className="imcrm-mt-0.5 imcrm-flex imcrm-items-center imcrm-gap-2">
                                    <span className="imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">{t.slug}</span>
                                    <Badge dot variant={STATUS_BADGE[t.status]} className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]">
                                        {STATUS_LABEL[t.status]}
                                    </Badge>
                                    {t.archived && (
                                        <Badge variant="secondary" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]">
                                            <Archive className="imcrm-h-2.5 imcrm-w-2.5" /> {__('Archivada')}
                                        </Badge>
                                    )}
                                </div>
                            )}
                        </div>
                        <SheetCloseButton aria-label={__('Cerrar')} />
                    </div>
                </SheetHeader>

                <SheetBody className="imcrm-flex imcrm-flex-col imcrm-gap-6">
                    {detail.isLoading && (
                        <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                            <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> {__('Cargando detalle…')}
                        </div>
                    )}
                    {loadFailed(detail) && (
                        <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudo cargar el detalle.')}</p>
                    )}
                    {detail.data && t && (
                        <>
                            {/* Gestión */}
                            <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                                <h3 className="imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                                    {__('Gestión')}
                                </h3>
                                <div className="imcrm-flex imcrm-items-end imcrm-gap-2">
                                    <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                                        <Label className="imcrm-text-xs">{__('Nombre')}</Label>
                                        <Input value={name} onChange={(e) => setName(e.target.value)} className="imcrm-h-9" />
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="imcrm-gap-1.5"
                                        disabled={busy || name.trim() === '' || name.trim() === t.name}
                                        onClick={() => void run({ name: name.trim() })}
                                    >
                                        <Save className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Guardar')}
                                    </Button>
                                </div>
                                <div className="imcrm-flex imcrm-items-end imcrm-gap-2">
                                    <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-1">
                                        <Label className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-xs">
                                            <CalendarClock className="imcrm-h-3 imcrm-w-3" /> {__('Suscripción paga hasta')}
                                        </Label>
                                        <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="imcrm-h-9" />
                                    </div>
                                    <Button size="sm" variant="outline" className="imcrm-gap-1.5" disabled={busy} onClick={saveSubscription}>
                                        <Save className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Aplicar')}
                                    </Button>
                                </div>
                                <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                    {__('Al vencer, se aplica la política de «Prueba y vencimientos» (Planes). Vacío = sin vencimiento.')}
                                </p>
                                {t.plan === 'trial' && (
                                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-p-3" data-testid="tenant-trial-editor">
                                        <Label className="imcrm-flex imcrm-items-center imcrm-gap-1 imcrm-text-xs">
                                            <CalendarClock className="imcrm-h-3 imcrm-w-3" /> {__('Fin de la prueba')}
                                        </Label>
                                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-end imcrm-gap-2">
                                            <Input
                                                type="date"
                                                value={trialEnd}
                                                onChange={(e) => setTrialEnd(e.target.value)}
                                                className="imcrm-h-9 imcrm-w-44"
                                                data-testid="tenant-trial-date"
                                            />
                                            <Button size="sm" variant="outline" disabled={busy} onClick={() => saveTrialEnd(trialEnd)} data-testid="tenant-trial-save">
                                                <Save className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Aplicar')}
                                            </Button>
                                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => extendTrial(7)} data-testid="tenant-trial-plus7">
                                                {__('+7 días')}
                                            </Button>
                                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => extendTrial(15)}>
                                                {__('+15 días')}
                                            </Button>
                                        </div>
                                        <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                            {t.access?.state === 'locked'
                                                ? __('La prueba terminó y la cuenta está pausada. Extiéndela para que vuelva a funcionar al instante.')
                                                : __('Vacío = la prueba no vence.')}
                                        </p>
                                    </div>
                                )}
                            </section>

                            {/* v0.1.449 (ADR-S108) — modo agencia. */}
                            <TenantAgencySection t={t} busy={busy} onUpdate={run} />

                            {/* Uso vs. límites */}
                            <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                                <h3 className="imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                                    {__('Uso vs. límites del plan')}
                                </h3>
                                <UsageRow label={__('Registros')} used={t.usage.records} limit={detail.data.limits.max_records} />
                                <UsageRow label={__('Usuarios')} used={t.usage.users} limit={detail.data.limits.max_users} />
                                {/* C3 — invitados de afuera: su propio tope, no ocupan usuario. */}
                                <UsageRow label={__('Invitados')} used={t.usage.guests ?? 0} limit={detail.data.limits.max_guests ?? null} />
                                <UsageRow label={__('Automatizaciones')} used={t.usage.automations} limit={detail.data.limits.max_automations} />
                                <UsageRow label={__('Espacio')} used={formatMb(t.usage.storage_bytes)} limit={detail.data.limits.max_storage_mb} suffix=" MB" />
                                {/* Correos por el SMTP de la PLATAFORMA (ADR-S18): es lo que
                                    le cuesta al operador. Con SMTP propio, la empresa no
                                    consume cuota y se muestra como ilimitado. */}
                                <UsageRow
                                    label={__('Correos este mes')}
                                    used={detail.data.emails_month ?? 0}
                                    limit={detail.data.own_smtp ? null : detail.data.limits.max_emails_month}
                                />
                                {detail.data.own_smtp && (
                                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                        {__('Esta empresa tiene SMTP propio: sus correos no salen por la plataforma.')}
                                    </p>
                                )}
                                {/* Pedidos al asistente con la clave de la PLATAFORMA (ADR-S21). */}
                                <UsageRow
                                    label={__('Pedidos IA este mes')}
                                    used={detail.data.ai_requests_month ?? 0}
                                    limit={detail.data.own_ai_key ? null : detail.data.limits.max_ai_requests_month}
                                />
                                {detail.data.own_ai_key && (
                                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                        {__('Esta empresa usa su propia clave IA: sus pedidos no consumen la de la plataforma.')}
                                    </p>
                                )}
                            </section>

                            {/* Miembros (v0.1.240: se gestionan desde aquí — invitar, rol, quitar) */}
                            <TenantMembersSection
                                tenantId={t.id}
                                members={detail.data.members}
                                impersonating={impersonate.isPending}
                                onImpersonate={(userId, who) => void doImpersonate(userId, who)}
                            />

                            {/* v0.1.437 — qué módulos usa y cuánto (lo mismo que Plataforma → Uso). */}
                            <TenantUsageSection tenantId={t.id} />

                            {/* v0.1.412 — tiendas (suspender una que se usa mal). */}
                            <TenantShopsSection tenantId={t.id} />

                            {error !== null && <p className="imcrm-text-sm imcrm-text-destructive">{error}</p>}
                        </>
                    )}
                </SheetBody>

                {t && (
                    <SheetFooter className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2">
                        {t.archived ? (
                            <Button size="sm" variant="outline" className="imcrm-gap-1.5" disabled={busy} onClick={() => void run({ archived: false })}>
                                <ArchiveRestore className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Desarchivar')}
                            </Button>
                        ) : (
                            <Button size="sm" variant="outline" className="imcrm-gap-1.5" disabled={busy} onClick={() => void run({ archived: true })}>
                                <Archive className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Archivar')}
                            </Button>
                        )}
                        <Button size="sm" variant="outline" className="imcrm-gap-1.5 imcrm-text-destructive hover:imcrm-text-destructive" disabled={busy} onClick={() => void remove()}>
                            <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Borrar empresa')}
                        </Button>
                    </SheetFooter>
                )}
            </SheetContent>
        </Sheet>
    );
}

/**
 * v0.1.240 — Miembros de una empresa desde la consola: invitar por email (si
 * no tiene cuenta se le crea y le llega el correo), cambiar el rol, reenviar
 * invitaciones y quitar, con los mismos guard rails que el panel del admin de
 * la empresa. El límite de usuarios del plan NO aplica aquí: decide el operador.
 * Los clientes del portal sólo se cuentan (su acceso vive en la ficha).
 */
function TenantMembersSection({
    tenantId,
    members,
    impersonating,
    onImpersonate,
}: {
    tenantId: number;
    members: PlatformTenantDetail['members'];
    impersonating: boolean;
    onImpersonate: (userId: number, name: string) => void;
}): JSX.Element {
    const add = useAddTenantMember();
    const update = useUpdateTenantMember();
    const remove = useRemoveTenantMember();
    const resend = useResendTenantInvite();
    const staff = members.filter((m) => m.role !== 'client');
    const clients = members.length - staff.length;

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-2" data-testid="tenant-members">
            <h3 className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                <Users className="imcrm-h-3.5 imcrm-w-3.5" /> {__('Miembros')} ({staff.length})
            </h3>
            <MemberInviteForm
                idPrefix={`tenant-${tenantId}-member`}
                stacked
                onSubmit={(input) => add.mutateAsync({ tenantId, input })}
            />
            <ul className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                {staff.map((m) => (
                    <MemberRow
                        key={m.user_id}
                        member={m}
                        onRole={(role) => update.mutateAsync({ tenantId, userId: m.user_id, input: { role } })}
                        onResend={() => resend.mutateAsync({ tenantId, userId: m.user_id })}
                        onRemove={() => remove.mutateAsync({ tenantId, userId: m.user_id })}
                        extra={
                            !m.disabled && !m.pending ? (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="imcrm-h-8 imcrm-gap-1 imcrm-px-2 imcrm-text-xs"
                                    disabled={impersonating}
                                    onClick={() => onImpersonate(m.user_id, m.name)}
                                    title={__('Entrar como este usuario (soporte)')}
                                >
                                    <LogIn className="imcrm-h-3 imcrm-w-3" />
                                    {__('Impersonar')}
                                </Button>
                            ) : null
                        }
                    />
                ))}
                {staff.length === 0 && <li className="imcrm-text-sm imcrm-text-muted-foreground">{__('Sin miembros')}</li>}
            </ul>
            {clients > 0 && (
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {clients} {clients === 1 ? __('cliente del portal') : __('clientes del portal')} {__('(su acceso se maneja desde la ficha de cada registro)')}
                </p>
            )}
        </section>
    );
}

/**
 * v0.1.338 (ADR-S87) — Bajo el plan de cada empresa: cuánto le queda de prueba,
 * si está pausada y por qué, o de qué plan venía si pasó a prueba por no renovar.
 */
function AccessLine({ t }: { t: PlatformTenant }): JSX.Element | null {
    const a = t.access;
    if (!a) return null;
    let text: string | null = null;
    let tone = 'imcrm-text-muted-foreground';
    if (a.state === 'locked') {
        text = a.reason === 'trial_ended' ? __('Pausada · terminó la prueba') : __('Pausada · venció el plan');
        tone = 'imcrm-text-destructive';
    } else if (a.state === 'read_only' && (a.reason === 'agency' || a.reason === 'agency_paused')) {
        text = a.reason === 'agency_paused' ? __('Solo lectura · la pausó su agencia') : __('Solo lectura · por su agencia');
        tone = 'imcrm-text-warning';
    } else if (a.trial) {
        const left = daysLeft(a.ends_at);
        text = left === null ? __('Prueba sin fecha de fin') : left === 1 ? __('Prueba · queda 1 día') : `${__('Prueba · quedan')} ${left} ${__('días')}`;
        if (left !== null && left <= 3) tone = 'imcrm-text-warning';
    }
    if (t.lapsed_from) text = `${text ?? ''}${text ? ' · ' : ''}${__('venía de')} ${t.lapsed_from.plan}`;
    if (!text) return null;
    return (
        <span className={cn('imcrm-mt-0.5 imcrm-block imcrm-text-[11px]', tone)} data-testid="tenant-access-line">
            {text}
        </span>
    );
}
