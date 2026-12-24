import { useState } from 'react';
import {
    BarChart3,
    Bot,
    CalendarClock,
    ClipboardCheck,
    ClipboardList,
    DoorOpen,
    FileText,
    Info,
    Inbox,
    MessageCircle,
    PenLine,
    ShoppingBag,
    Sparkles,
    Zap,
    type LucideIcon,
} from 'lucide-react';
import {
    COMPANY_MODULES,
    COMPANY_MODULE_CATALOG,
    COMPANY_MODULE_GROUPS,
    COMPANY_MODULE_PARENT,
    companyModuleKeepsLabel,
    companyModuleUsageLabel,
    isCompanyModuleOff,
    unusedCompanyModules,
    type CompanyModule,
    type CompanyModuleInfo,
} from '@imagina-base/shared';

import { Switch } from '@/admin/widgets/widgetUi';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { useCompanyModules, useSaveCompanyModules } from '@/hooks/useCompanyModules';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';

const ICONS: Record<CompanyModule, LucideIcon> = {
    dashboards: BarChart3,
    automations: Zap,
    documents: FileText,
    signatures: PenLine,
    approvals: ClipboardCheck,
    forms: ClipboardList,
    booking: CalendarClock,
    shop: ShoppingBag,
    portal: DoorOpen,
    widgets: MessageCircle,
    helpdesk: Inbox,
    ai: Sparkles,
    agents: Bot,
};

/**
 * v0.1.529 (ADR-S134) — Ajustes → Módulos: qué partes de la app usa la empresa.
 * Un interruptor por módulo, con lo que hay EN USO a la vista: apagar esconde,
 * no detiene, y la fila lo dice cuando algo publicado va a seguir andando. El
 * cambio se guarda solo y se ve al instante en el menú.
 */
export function CompanyModulesPanel(): JSX.Element {
    const q = useCompanyModules();
    const toast = useToast();
    const save = useSaveCompanyModules((e) => toast.error(e instanceof Error && e.message ? e.message : __('No se pudo guardar el cambio.')));
    // Para deshacer «Dejar sólo lo que usamos» mientras se está en la pantalla.
    const [before, setBefore] = useState<CompanyModule[] | null>(null);

    if (loadFailed(q)) {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-items-start imcrm-gap-3">
                <p className="imcrm-text-sm imcrm-text-destructive" role="alert">
                    {__('No se pudieron cargar los módulos.')}
                </p>
                <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
                    {__('Reintentar')}
                </Button>
            </div>
        );
    }
    if (!q.data) return <Card className="imcrm-h-60 imcrm-animate-pulse" aria-busy />;

    const { off, usage } = q.data;
    const on = COMPANY_MODULES.filter((k) => !isCompanyModuleOff(off, k)).length;
    const unused = unusedCompanyModules(q.data);

    const toggle = (key: CompanyModule, value: boolean): void => {
        setBefore(null);
        save(value ? off.filter((k) => k !== key) : [...off, key]);
    };

    return (
        <div className="imcrm-flex imcrm-max-w-2xl imcrm-flex-col imcrm-gap-5" data-testid="company-modules" data-tour="settings-modules">
            <div className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-muted/40 imcrm-p-3 imcrm-text-[12.5px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                <Info className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                <p>
                    {__('Apaga lo que tu empresa no usa y deja de verse para todo el equipo. No se borra nada ni se detiene lo que ya funciona: al volver a encenderlo, todo aparece como estaba.')}
                </p>
            </div>

            <div className="imcrm-flex imcrm-min-h-8 imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2">
                <p className="imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground" data-testid="company-modules-count" aria-live="polite">
                    {sprintf(__('%1$d de %2$d a la vista'), on, COMPANY_MODULES.length)}
                </p>
                {before !== null ? (
                    <Button
                        size="sm"
                        variant="outline"
                        data-testid="company-modules-undo"
                        onClick={() => {
                            save(before);
                            setBefore(null);
                        }}
                    >
                        {__('Deshacer')}
                    </Button>
                ) : (
                    unused.length > 0 && (
                        <Button
                            size="sm"
                            variant="outline"
                            data-testid="company-modules-tidy"
                            title={__('Apaga los módulos que no tienen nada en uso. Los puedes volver a encender cuando quieras.')}
                            onClick={() => {
                                setBefore(off);
                                save([...off, ...unused]);
                            }}
                        >
                            {__('Dejar sólo lo que usamos')}
                        </Button>
                    )
                )}
            </div>

            {COMPANY_MODULE_GROUPS.map((g) => (
                <section key={g.id} className="imcrm-flex imcrm-flex-col imcrm-gap-2" aria-labelledby={`modules-${g.id}`}>
                    <h2 id={`modules-${g.id}`} className="imcrm-text-[13px] imcrm-font-semibold">
                        {__(g.label)}
                    </h2>
                    <div className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-card">
                        {COMPANY_MODULE_CATALOG.filter((m) => m.group === g.id).map((m) => (
                            <ModuleRow
                                key={m.key}
                                info={m}
                                visible={!isCompanyModuleOff(off, m.key)}
                                blockedBy={parentOff(off, m.key)}
                                used={companyModuleUsageLabel(m, usage[m.key])}
                                keeps={companyModuleKeepsLabel(m, usage[m.key])}
                                onChange={(v) => toggle(m.key, v)}
                            />
                        ))}
                    </div>
                </section>
            ))}

            <p className="imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground">
                {__('Esto ordena lo que se ve; quién puede hacer cada cosa se decide en Roles. Lo que ya está en un registro (un documento por firmar, un pedido, una aprobación) se sigue viendo.')}
            </p>
        </div>
    );
}

/** El módulo que lo contiene, si es el que está apagado («Agentes» sin IA). */
function parentOff(off: readonly CompanyModule[], key: CompanyModule): CompanyModuleInfo | null {
    const parent = COMPANY_MODULE_PARENT[key];
    if (!parent || !off.includes(parent)) return null;
    return COMPANY_MODULE_CATALOG.find((m) => m.key === parent) ?? null;
}

function ModuleRow({
    info,
    visible,
    blockedBy,
    used,
    keeps,
    onChange,
}: {
    info: CompanyModuleInfo;
    visible: boolean;
    blockedBy: CompanyModuleInfo | null;
    /** «2 formularios publicados». */
    used: string | null;
    /** Qué pasa con eso si se apaga. */
    keeps: string | null;
    onChange: (v: boolean) => void;
}): JSX.Element {
    const Icon = ICONS[info.key];
    return (
        <div className="imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-p-3" data-testid={`company-module-${info.key}`} data-on={visible || undefined}>
            <span
                className={cn(
                    'imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-transition-colors',
                    visible ? 'imcrm-bg-primary/10 imcrm-text-primary' : 'imcrm-bg-muted imcrm-text-muted-foreground',
                )}
                aria-hidden
            >
                <Icon className="imcrm-h-4 imcrm-w-4" />
            </span>
            <div className="imcrm-min-w-0 imcrm-flex-1">
                <p className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-x-2 imcrm-gap-y-1 imcrm-text-[13px] imcrm-font-medium imcrm-leading-snug">
                    {__(info.label)}
                    {used && (
                        <span
                            className="imcrm-rounded-full imcrm-bg-muted imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-text-muted-foreground"
                            data-testid={`company-module-usage-${info.key}`}
                        >
                            {used}
                        </span>
                    )}
                </p>
                <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-leading-snug imcrm-text-muted-foreground">
                    {__(info.description)} {visible && __(info.where)}
                </p>
                {blockedBy && (
                    <p className="imcrm-mt-0.5 imcrm-text-xs imcrm-leading-snug imcrm-text-muted-foreground">{sprintf(__('Se enciende con «%s».'), __(blockedBy.label))}</p>
                )}
                {!visible && keeps && (
                    <p className="imcrm-mt-1 imcrm-text-xs imcrm-font-medium imcrm-leading-snug imcrm-text-amber-700 dark:imcrm-text-amber-400" data-testid={`company-module-keeps-${info.key}`}>
                        {__(keeps)}
                    </p>
                )}
            </div>
            <span className="imcrm-pt-0.5">
                <Switch checked={visible} onChange={onChange} label={__(info.label)} disabled={blockedBy !== null} testId={`company-module-toggle-${info.key}`} />
            </span>
        </div>
    );
}
