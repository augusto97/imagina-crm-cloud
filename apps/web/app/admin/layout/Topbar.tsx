import { ActiveTimerChip } from '@/admin/layout/ActiveTimerChip';
import { Building2, ChevronsUpDown, Menu, Search, Sparkles } from 'lucide-react';

import { assistantPanel, useAssistantPanelOpen } from '@/admin/assistant/assistantPanelStore';
import { HelpTopbarButton } from '@/admin/help/HelpTopbarButton';
import { IncidentsPill } from '@/admin/layout/IncidentsPill';
import { JobsTray } from '@/admin/jobs/JobsTray';
import { NotificationBell } from '@/admin/layout/NotificationBell';
import { UserMenu } from '@/admin/layout/UserMenu';
import { WhatsNewButton } from '@/admin/whats-new/WhatsNewButton';
import { useSession } from '@/cloud/session';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { useBrandingData, workspaceTitleFor } from '@/hooks/useBranding';
import { useAppIdentity } from '@/hooks/useAppIdentity';
import { BrandMark } from '@/components/BrandMark';
import { moduleEnabled } from '@/lib/cloudFeatures';
import { useCompanyModuleOff } from '@/lib/companyModules';
import { __ } from '@/lib/i18n';
import { PALETTE_SHORTCUT_LABEL } from '@/lib/shortcuts';
import { CAP, useCan } from '@/lib/permissions';
import { useIsGuest } from '@/lib/guest';
import { usePlanModuleOff } from '@/components/PlanModuleNotice';
import { useWorkspaces } from '@/cloud/workspaceSwitch';
import { WorkspaceMenuItems } from '@/admin/layout/WorkspaceSwitcher';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/**
 * Topbar:
 *  - Izquierda: hamburger del drawer (sólo mobile) + logo y nombre del
 *    workspace (sólo mobile, v0.1.169: en el teléfono el panel del sidebar
 *    está cerrado casi siempre, así que sin esto la barra quedaba vacía y
 *    no se sabía en qué empresa estabas). En escritorio el nombre vive en
 *    el panel interno del sidebar doble.
 *  - Centro/derecha (v0.1.286): el BUSCADOR visible (abre la paleta, también
 *    en táctil, donde no hay Ctrl+K), problemas, asistente, avisos, tema y el
 *    menú de la persona (cuenta, empresa, atajos, cerrar sesión).
 *  - v0.1.342 — con la barra de pestañas de abajo (`onMenuClick` ausente, el
 *    shell de la empresa), en el celular la barra superior queda limpia: la
 *    empresa (tocarla cambia de empresa si hay más de una), problemas, el
 *    cronómetro y el asistente. Buscar, Avisos y la cuenta viven abajo. La
 *    hamburguesa sólo queda para el shell de invitados (que no tiene pestañas).
 */
export function Topbar({
    onMenuClick,
    onSearchClick,
    onShowShortcuts,
}: {
    onMenuClick?: () => void;
    onSearchClick?: () => void;
    onShowShortcuts?: () => void;
} = {}): JSX.Element {
    const hasTabBar = onMenuClick === undefined;
    const assistantOpen = useAssistantPanelOpen();
    // v0.1.338 (ADR-S87) — sin «Inteligencia artificial» en el plan, no hay asistente.
    const aiPlanOff = usePlanModuleOff('ai');
    const aiHidden = useCompanyModuleOff('ai');
    const aiOff = aiPlanOff || aiHidden;
    const branding = useBrandingData();
    const activeTenantId = useSession((s) => s.activeTenantId);
    const memberships = useSession((s) => s.memberships);
    const membership = memberships.find((m) => m.tenant_id === activeTenantId);
    const identity = useAppIdentity({ workspaceName: membership?.tenant_name ?? null });
    const workspaceTitle = workspaceTitleFor(branding.data, membership?.tenant_name ?? null, identity.name);
    // C2 — «Usar el asistente IA» (rol propio); C3 — un invitado no lo usa.
    const canUseAssistant = useCan(CAP.USE_AI_ASSISTANT);
    const isGuest = useIsGuest();

    return (
        <header className="imcrm-admin-topbar imcrm-flex imcrm-h-12 imcrm-shrink-0 imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-border-b imcrm-border-border imcrm-bg-background imcrm-px-2 sm:imcrm-gap-4 sm:imcrm-px-6 lg:imcrm-h-10 lg:imcrm-px-4">
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-items-center imcrm-gap-1">
                {/* Hamburguesa: sólo el shell de invitados, que no tiene pestañas abajo. */}
                {onMenuClick && (
                    <button
                        type="button"
                        onClick={onMenuClick}
                        aria-label={__('Abrir menú')}
                        data-testid="imcrm-menu-button"
                        className="imcrm-inline-flex imcrm-h-10 imcrm-w-10 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-lg imcrm-text-foreground/80 imcrm-transition-colors hover:imcrm-bg-accent lg:imcrm-hidden"
                    >
                        <Menu className="imcrm-h-5 imcrm-w-5" />
                    </button>
                )}
                {/* Marca de la empresa (sólo celular); con varias empresas, tocarla cambia de empresa. */}
                <MobileWorkspaceTitle
                    markUrl={identity.markUrl}
                    markName={branding.data?.inherited ? identity.name : workspaceTitle}
                    title={workspaceTitle}
                    switchable={hasTabBar}
                />
                {/* Buscador (escritorio): parece un campo, abre la paleta. */}
                {onSearchClick && (
                    <button
                        type="button"
                        onClick={onSearchClick}
                        data-testid="topbar-search"
                        data-tour="topbar-search"
                        aria-keyshortcuts="Control+K Meta+K"
                        className="imcrm-hidden imcrm-h-7 imcrm-w-full imcrm-max-w-sm imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-canvas imcrm-px-2.5 imcrm-text-[13px] imcrm-text-muted-foreground imcrm-transition-colors hover:imcrm-border-foreground/20 hover:imcrm-text-foreground lg:imcrm-flex"
                    >
                        <Search className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" />
                        <span className="imcrm-flex-1 imcrm-truncate imcrm-text-left">{__('Buscar listas, registros, tableros…')}</span>
                        <kbd aria-hidden className="imcrm-shrink-0 imcrm-rounded imcrm-border imcrm-border-border imcrm-bg-background imcrm-px-1.5 imcrm-text-[10px] imcrm-font-medium">
                            {PALETTE_SHORTCUT_LABEL}
                        </kbd>
                    </button>
                )}
            </div>

            <div className="imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 sm:imcrm-gap-2">
                {/* v0.1.291 — el cronómetro en curso (registro de tiempo). */}
                {!isGuest && <ActiveTimerChip />}

                {/* v0.1.285 — algo que corre solo dejó de funcionar. */}
                {!isGuest && <IncidentsPill />}

                {/* v0.1.526 — importaciones, cambios y exportaciones que siguen solos. */}
                {!isGuest && <JobsTray />}

                {/* Buscador (mobile/tablet): sólo la lupa — con pestañas abajo vive allá. */}
                {onSearchClick && !hasTabBar && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={__('Buscar')}
                        title={__('Buscar')}
                        data-testid="topbar-search-icon"
                        data-tour="topbar-search"
                        className="lg:imcrm-hidden"
                        onClick={onSearchClick}
                    >
                        <Search className="imcrm-h-4 imcrm-w-4" />
                    </Button>
                )}

                {/* v0.1.181 — asistente IA (ADR-S21). */}
                {canUseAssistant && !isGuest && !aiOff && (
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={__('Asistente IA')}
                    title={__('Asistente IA')}
                    aria-pressed={assistantOpen}
                    data-testid="imcrm-ai-toggle"
                    data-tour="topbar-assistant"
                    className={assistantOpen ? 'imcrm-bg-accent imcrm-text-primary' : 'imcrm-text-primary'}
                    onClick={assistantPanel.toggle}
                >
                    <Sparkles className="imcrm-h-4 imcrm-w-4" />
                </Button>
                )}

                {/* Fase 7 — novedades (en el teléfono van en el menú de la persona). */}
                {!isGuest && <WhatsNewButton className="imcrm-hidden sm:imcrm-flex" />}

                {/* Con pestañas abajo, en el celular los avisos tienen su pestaña. */}
                {moduleEnabled('mentions') && (
                    <div className={cn(hasTabBar && 'imcrm-hidden lg:imcrm-block')}>
                        <NotificationBell />
                    </div>
                )}

                {/* Fase 7 — Ayuda (a la derecha de la campana; en el teléfono, en el menú). */}
                {!isGuest && <HelpTopbarButton />}

                {/* v0.1.112 — claro ⇄ oscuro (en el teléfono vive en el menú
                    de la persona: la barra no tiene lugar para todo). */}
                <ThemeToggle className="imcrm-hidden imcrm-text-foreground sm:imcrm-inline-flex" />

                {/* Con pestañas abajo, en el celular la cuenta está en «Más». */}
                <div className={cn('imcrm-flex', hasTabBar && 'imcrm-hidden lg:imcrm-flex')}>
                    <UserMenu onShowShortcuts={onShowShortcuts} />
                </div>
            </div>
        </header>
    );
}

/**
 * v0.1.342 — La empresa en la barra superior del celular. Con más de una (y
 * sin dominio propio que la fije), es el botón para pasar a otra: antes eso
 * sólo se podía desde el menú de la cuenta.
 */
function MobileWorkspaceTitle({
    markUrl,
    markName,
    title,
    switchable,
}: {
    markUrl: string | null;
    /** v0.1.450 — las iniciales de la marca (la de la agencia en una empresa cliente). */
    markName: string;
    title: string;
    switchable: boolean;
}): JSX.Element {
    const { memberships, locked } = useWorkspaces();
    const canSwitch = switchable && memberships.length > 1 && !locked;
    const body = (
        <>
            <BrandMark url={markUrl} name={markName} className="imcrm-h-7 imcrm-w-7 imcrm-text-[11px]" />
            <span className="imcrm-truncate imcrm-text-[15px] imcrm-font-semibold imcrm-text-foreground">{title}</span>
        </>
    );
    if (!canSwitch) {
        return (
            <span className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2 imcrm-pl-1 lg:imcrm-hidden" data-testid="imcrm-topbar-brand">
                {body}
            </span>
        );
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    data-testid="imcrm-topbar-brand"
                    title={__('Cambiar de empresa')}
                    className="imcrm-flex imcrm-min-w-0 imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-py-1 imcrm-pl-1 imcrm-pr-1.5 imcrm-text-left imcrm-transition-colors active:imcrm-bg-muted data-[state=open]:imcrm-bg-muted lg:imcrm-hidden"
                >
                    {body}
                    <ChevronsUpDown className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="imcrm-w-72">
                <DropdownMenuLabel className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                    <Building2 className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Tus empresas')}
                </DropdownMenuLabel>
                <WorkspaceMenuItems />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
