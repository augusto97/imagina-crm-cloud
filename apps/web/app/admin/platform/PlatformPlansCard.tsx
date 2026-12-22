import { useEffect, useState } from 'react';
import { CreditCard, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { PLAN_MODULE_CATALOG, readDisabledModules, type PlanModule, type PlatformPlan } from '@imagina-base/shared';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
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
    useCreatePlan,
    useDeletePlan,
    usePlatformPlans,
    useUpdatePlan,
} from '@/hooks/usePlatform';
import { ApiError } from '@/lib/api';
import { __ } from '@/lib/i18n';

import { formatNumber } from '@/lib/tenantFormat';

import { PlanModulesPicker } from './PlanModulesPicker';
/** `''` (vacío) = ilimitado / sin precio (null); un número = ese valor. */
function toLimit(v: string): number | null {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}
const limitStr = (v: number | null): string => (v === null ? '' : String(v));
const fmtLimit = (v: number | null): string => (v === null ? '∞' : formatNumber(v));

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

/**
 * Planes (operador, ADR-S15 F3). La grilla es de SOLO LECTURA — valores
 * formateados, sin inputs por celda — y toda la edición/alta vive en un panel
 * lateral (mucho menos ruido que la vieja tabla de formularios).
 */
export function PlatformPlansCard(): JSX.Element {
    const plans = usePlatformPlans();
    const del = useDeletePlan();
    // `null` = cerrado · `'new'` = alta · un slug = edición de ese plan.
    const [sheet, setSheet] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const remove = async (p: PlatformPlan): Promise<void> => {
        setError(null);
        if (!confirm(`${__('¿Borrar el plan')} "${p.name}"?`)) return;
        try {
            await del.mutateAsync(p.slug);
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    const editing = sheet !== null && sheet !== 'new' ? (plans.data ?? []).find((p) => p.slug === sheet) ?? null : null;

    return (
        <Card>
            <CardHeader>
                <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-3">
                    <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                        <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                            <CreditCard className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        </span>
                        <div>
                            <CardTitle>{__('Planes')}</CardTitle>
                            <CardDescription>
                                {__('Límites y precios de cada plan. Un plan con precio aparece solo en el checkout de las empresas; sin precio = no se vende self-serve.')}
                            </CardDescription>
                        </div>
                    </div>
                    <Button size="sm" className="imcrm-shrink-0 imcrm-gap-1.5" onClick={() => setSheet('new')}>
                        <Plus className="imcrm-h-4 imcrm-w-4" />
                        {__('Nuevo plan')}
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="imcrm-flex imcrm-flex-col imcrm-gap-4">
                {error !== null && (
                    <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                        {error}
                    </div>
                )}

                {plans.isLoading ? (
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-py-6 imcrm-text-sm imcrm-text-muted-foreground">
                        <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                        {__('Cargando planes…')}
                    </div>
                ) : (
                    <div className="imcrm-overflow-x-auto">
                        <table className="imcrm-w-full imcrm-border-collapse imcrm-text-sm">
                            <thead>
                                <tr className="imcrm-border-b imcrm-border-border imcrm-text-left imcrm-text-xs imcrm-uppercase imcrm-tracking-wider imcrm-text-muted-foreground">
                                    <th className="imcrm-py-2 imcrm-pr-3 imcrm-font-medium">{__('Plan')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Registros')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Usuarios')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Invitados')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Automat.')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Espacio')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('Correos/mes')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('IA/mes')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('USD/mes')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium imcrm-text-right">{__('COP/mes')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium" title={__('Empresas cliente incluidas y valor por cada extra')}>{__('Agencias')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium">{__('Incluye')}</th>
                                    <th className="imcrm-px-2 imcrm-py-2 imcrm-font-medium"><span className="imcrm-sr-only">{__('Acciones')}</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {(plans.data ?? []).map((p) => (
                                    <tr key={p.slug} className="imcrm-border-b imcrm-border-border/60 imcrm-transition-colors last:imcrm-border-b-0 hover:imcrm-bg-muted/30">
                                        <td className="imcrm-py-2.5 imcrm-pr-3">
                                            <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setSheet(p.slug)}
                                                    className="imcrm-font-medium imcrm-text-foreground hover:imcrm-text-primary hover:imcrm-underline"
                                                >
                                                    {p.name}
                                                </button>
                                                {!p.is_active && (
                                                    <Badge variant="secondary" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]">{__('Inactivo')}</Badge>
                                                )}
                                            </div>
                                            <div className="imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">{p.slug}</div>
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_records)}</td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_users)}</td>
                                        {/* C3 — invitados de afuera: no ocupan usuario, tienen su tope. */}
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_guests ?? null)}</td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_automations)}</td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">
                                            {p.max_storage_mb === null ? '∞' : `${formatNumber(p.max_storage_mb)} MB`}
                                        </td>
                                        {/* Cuota de correo por el SMTP de la plataforma (ADR-S18):
                                            con SMTP propio el cliente no consume nada de esto. */}
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_emails_month)}</td>
                                        {/* Pedidos al asistente con la clave de la plataforma (ADR-S21):
                                            con clave propia la empresa no consume nada de esto. */}
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">{fmtLimit(p.max_ai_requests_month)}</td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">
                                            {p.price_usd === null ? <span className="imcrm-text-muted-foreground">—</span> : USD.format(p.price_usd)}
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-text-right imcrm-tabular-nums">
                                            {p.price_cop === null ? <span className="imcrm-text-muted-foreground">—</span> : COP.format(p.price_cop)}
                                        </td>
                                        {/* v0.1.454 — para agencias: incluidas + valor por extra. */}
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-whitespace-nowrap imcrm-text-xs" data-testid="plan-agency-summary">
                                            {p.agency_included_clients === null || p.agency_included_clients === undefined ? (
                                                <span className="imcrm-text-muted-foreground">—</span>
                                            ) : (
                                                <span>
                                                    {formatNumber(p.agency_included_clients)} {__('incl.')}
                                                    {p.agency_extra_usd !== null && p.agency_extra_usd !== undefined && ` · +${USD.format(p.agency_extra_usd)}`}
                                                    {p.agency_extra_cop !== null && p.agency_extra_cop !== undefined && ` · +${COP.format(p.agency_extra_cop)}`}
                                                </span>
                                            )}
                                        </td>
                                        {/* v0.1.338 — módulos que el plan incluye. */}
                                        <td className="imcrm-px-2 imcrm-py-2.5 imcrm-whitespace-nowrap" data-testid="plan-modules-summary">
                                            {(p.disabled_modules ?? []).length === 0 ? (
                                                <span className="imcrm-text-muted-foreground">{__('Todo')}</span>
                                            ) : (
                                                <span title={(p.disabled_modules ?? []).map((k) => PLAN_MODULE_CATALOG.find((m) => m.key === k)?.label ?? k).join(', ')}>
                                                    {PLAN_MODULE_CATALOG.length - (p.disabled_modules ?? []).length}/{PLAN_MODULE_CATALOG.length} {__('módulos')}
                                                </span>
                                            )}
                                        </td>
                                        <td className="imcrm-px-2 imcrm-py-2.5">
                                            <div className="imcrm-flex imcrm-items-center imcrm-justify-end imcrm-gap-1">
                                                <Button variant="ghost" size="sm" className="imcrm-gap-1" onClick={() => setSheet(p.slug)} aria-label={`${__('Editar')} ${p.name}`}>
                                                    <Pencil className="imcrm-h-3.5 imcrm-w-3.5" />
                                                    {__('Editar')}
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="imcrm-text-destructive hover:imcrm-text-destructive"
                                                    disabled={del.isPending}
                                                    onClick={() => void remove(p)}
                                                    aria-label={`${__('Borrar')} ${p.name}`}
                                                >
                                                    <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                                </Button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </CardContent>

            <PlanSheet
                open={sheet !== null}
                plan={editing}
                onClose={() => setSheet(null)}
            />
        </Card>
    );
}

/**
 * Panel lateral de alta/edición de un plan. `plan` null = alta (slug editable);
 * con plan = edición (el slug no cambia).
 */
function PlanSheet({ open, plan, onClose }: { open: boolean; plan: PlatformPlan | null; onClose: () => void }): JSX.Element {
    const create = useCreatePlan();
    const update = useUpdatePlan();
    const [slug, setSlug] = useState('');
    const [name, setName] = useState('');
    const [rec, setRec] = useState('');
    const [usr, setUsr] = useState('');
    const [gst, setGst] = useState('');
    const [aut, setAut] = useState('');
    const [sto, setSto] = useState('');
    const [eml, setEml] = useState('');
    const [ai, setAi] = useState('');
    const [usd, setUsd] = useState('');
    const [cop, setCop] = useState('');
    // v0.1.454 — para agencias: empresas cliente incluidas y valor por cada extra.
    const [agInc, setAgInc] = useState('');
    const [agUsd, setAgUsd] = useState('');
    const [agCop, setAgCop] = useState('');
    const [active, setActive] = useState(true);
    const [modulesOff, setModulesOff] = useState<PlanModule[]>([]);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setSlug(plan?.slug ?? '');
        setName(plan?.name ?? '');
        setRec(limitStr(plan?.max_records ?? null));
        setUsr(limitStr(plan?.max_users ?? null));
        setGst(limitStr(plan?.max_guests ?? null));
        setAut(limitStr(plan?.max_automations ?? null));
        setSto(limitStr(plan?.max_storage_mb ?? null));
        setEml(limitStr(plan?.max_emails_month ?? null));
        setAi(limitStr(plan?.max_ai_requests_month ?? null));
        setUsd(limitStr(plan?.price_usd ?? null));
        setCop(limitStr(plan?.price_cop ?? null));
        setAgInc(limitStr(plan?.agency_included_clients ?? null));
        setAgUsd(limitStr(plan?.agency_extra_usd ?? null));
        setAgCop(limitStr(plan?.agency_extra_cop ?? null));
        setActive(plan?.is_active ?? true);
        setModulesOff(readDisabledModules(plan?.disabled_modules ?? []));
        setError(null);
    }, [plan, open]);

    const busy = create.isPending || update.isPending;

    const save = async (): Promise<void> => {
        setError(null);
        const body = {
            name: name.trim(),
            max_records: toLimit(rec),
            max_users: toLimit(usr),
            max_guests: toLimit(gst),
            max_automations: toLimit(aut),
            max_storage_mb: toLimit(sto),
            max_emails_month: toLimit(eml),
            max_ai_requests_month: toLimit(ai),
            price_usd: toLimit(usd),
            price_cop: toLimit(cop),
            agency_included_clients: toLimit(agInc),
            agency_extra_usd: toLimit(agUsd),
            agency_extra_cop: toLimit(agCop),
            is_active: active,
            disabled_modules: modulesOff,
        };
        try {
            if (plan) {
                await update.mutateAsync({ slug: plan.slug, input: body });
            } else {
                await create.mutateAsync({ slug: slug.trim(), ...body });
            }
            onClose();
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : __('Error'));
        }
    };

    return (
        <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
            <SheetContent aria-describedby={undefined}>
                <SheetHeader>
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-3">
                        <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                            <CreditCard className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        </span>
                        <div className="imcrm-min-w-0 imcrm-flex-1">
                            <SheetTitle>{plan ? `${__('Editar plan')} ${plan.name}` : __('Nuevo plan')}</SheetTitle>
                            {plan && <span className="imcrm-font-mono imcrm-text-[11px] imcrm-text-muted-foreground">{plan.slug}</span>}
                        </div>
                        <SheetCloseButton aria-label={__('Cerrar')} />
                    </div>
                </SheetHeader>

                <SheetBody className="imcrm-flex imcrm-flex-col imcrm-gap-5">
                    {!plan && (
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                            <Label htmlFor="ps-slug" className="imcrm-text-xs">{__('Slug (no cambia después)')}</Label>
                            <Input id="ps-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="growth" className="imcrm-font-mono" />
                        </div>
                    )}
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                        <Label htmlFor="ps-name" className="imcrm-text-xs">{__('Nombre')}</Label>
                        <Input id="ps-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Growth" />
                    </div>

                    <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                        <legend className="imcrm-mb-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Límites (vacío = ilimitado)')}
                        </legend>
                        <div className="imcrm-grid imcrm-grid-cols-3 imcrm-gap-3">
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-rec" className="imcrm-text-xs">{__('Registros')}</Label>
                                <Input id="ps-rec" type="number" min={0} value={rec} onChange={(e) => setRec(e.target.value)} placeholder="∞" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-usr" className="imcrm-text-xs">{__('Usuarios')}</Label>
                                <Input id="ps-usr" type="number" min={0} value={usr} onChange={(e) => setUsr(e.target.value)} placeholder="∞" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-gst" className="imcrm-text-xs">{__('Invitados')}</Label>
                                <Input id="ps-gst" type="number" min={0} value={gst} onChange={(e) => setGst(e.target.value)} placeholder="∞" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-aut" className="imcrm-text-xs">{__('Automatizaciones')}</Label>
                                <Input id="ps-aut" type="number" min={0} value={aut} onChange={(e) => setAut(e.target.value)} placeholder="∞" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-sto" className="imcrm-text-xs">{__('Espacio (MB)')}</Label>
                                <Input id="ps-sto" type="number" min={0} value={sto} onChange={(e) => setSto(e.target.value)} placeholder="∞" />
                            </div>
                        </div>
                        <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-3">
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-eml" className="imcrm-text-xs">{__('Correos / mes')}</Label>
                                <Input id="ps-eml" type="number" min={0} value={eml} onChange={(e) => setEml(e.target.value)} placeholder="∞" />
                                <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                    {__('Sólo los que salen por el SMTP de la plataforma; con SMTP propio no hay límite.')}
                                </span>
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-ai" className="imcrm-text-xs">{__('Pedidos IA / mes')}</Label>
                                <Input id="ps-ai" type="number" min={0} value={ai} onChange={(e) => setAi(e.target.value)} placeholder="∞" />
                                <span className="imcrm-text-[11px] imcrm-text-muted-foreground">
                                    {__('Mensajes al asistente con la clave de la plataforma; con clave propia no hay límite.')}
                                </span>
                            </div>
                        </div>
                    </fieldset>

                    <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                        <legend className="imcrm-mb-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Precio de checkout (vacío = no se vende en esa moneda)')}
                        </legend>
                        <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-3">
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-usd" className="imcrm-text-xs">{__('USD / mes (PayPal)')}</Label>
                                <Input id="ps-usd" type="number" min={0} value={usd} onChange={(e) => setUsd(e.target.value)} placeholder="—" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-cop" className="imcrm-text-xs">{__('COP / mes (Mercado Pago)')}</Label>
                                <Input id="ps-cop" type="number" min={0} value={cop} onChange={(e) => setCop(e.target.value)} placeholder="—" />
                            </div>
                        </div>
                    </fieldset>

                    {/* v0.1.454 (ADR-S108) — lo que paga una AGENCIA con este plan: el
                        precio de arriba incluye N empresas cliente y cada una de más
                        suma su valor al mes. Para el resto de las empresas no cambia nada. */}
                    <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-tour="platform-plan-agency">
                        <legend className="imcrm-mb-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Para agencias')}
                        </legend>
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            {__('Si una agencia tiene este plan, el precio de arriba incluye estas empresas cliente y cada una de más suma su valor al mes. No cuentan las archivadas ni las que la agencia pausó. Vacío en «Incluidas» = todas sin costo extra.')}
                        </p>
                        <div className="imcrm-grid imcrm-grid-cols-3 imcrm-gap-3">
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-ag-inc" className="imcrm-text-xs">{__('Empresas incluidas')}</Label>
                                <Input id="ps-ag-inc" type="number" min={0} value={agInc} onChange={(e) => setAgInc(e.target.value)} placeholder="∞" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-ag-usd" className="imcrm-text-xs">{__('USD por extra')}</Label>
                                <Input id="ps-ag-usd" type="number" min={0} value={agUsd} onChange={(e) => setAgUsd(e.target.value)} placeholder="—" />
                            </div>
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                                <Label htmlFor="ps-ag-cop" className="imcrm-text-xs">{__('COP por extra')}</Label>
                                <Input id="ps-ag-cop" type="number" min={0} value={agCop} onChange={(e) => setAgCop(e.target.value)} placeholder="—" />
                            </div>
                        </div>
                        {agInc.trim() !== '' && (agUsd.trim() === '' || agCop.trim() === '') && (
                            <p className="imcrm-text-[11px] imcrm-text-amber-700 dark:imcrm-text-amber-400">
                                {__('Sin valor por extra en una moneda, una agencia con más empresas de las incluidas no puede pagar en esa moneda.')}
                            </p>
                        )}
                    </fieldset>

                    <fieldset className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        <legend className="imcrm-mb-1 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                            {__('Qué incluye el plan')}
                        </legend>
                        <p className="imcrm-text-xs imcrm-text-muted-foreground">
                            {__('Lo que el plan no incluye se ve con un candado y no funciona; lo que la empresa ya configuró se conserva y vuelve al pasar a un plan que lo incluya.')}
                        </p>
                        <PlanModulesPicker disabled={modulesOff} onChange={setModulesOff} />
                    </fieldset>

                    <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                        {__('Plan activo (asignable y vendible)')}
                    </label>

                    {error !== null && <p className="imcrm-text-sm imcrm-text-destructive">{error}</p>}
                </SheetBody>

                <SheetFooter className="imcrm-flex imcrm-justify-end imcrm-gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
                        {__('Cancelar')}
                    </Button>
                    <Button
                        size="sm"
                        className="imcrm-gap-1.5"
                        disabled={busy || name.trim() === '' || (!plan && slug.trim() === '')}
                        onClick={() => void save()}
                    >
                        {busy ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <Save className="imcrm-h-4 imcrm-w-4" />}
                        {plan ? __('Guardar cambios') : __('Crear plan')}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
