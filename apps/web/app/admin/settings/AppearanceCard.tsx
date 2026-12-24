import { Check, Monitor, Moon, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { CardTitle } from '@/components/ui/card';
import { useSession } from '@/cloud/session';
import { __ } from '@/lib/i18n';
import { useTheme, type ThemeMode } from '@/lib/theme';
import { cn } from '@/lib/utils';

/**
 * v0.1.112 — Apariencia de la app: claro / oscuro / automático. El atajo rápido
 * es el botón de la barra de arriba; aquí están las tres opciones, que es el
 * único lugar (con el menú del celular) donde se vuelve a «Automático».
 *
 * v0.1.529 (K5) — Se guarda en la cuenta y vale en todos sus dispositivos; cada
 * opción muestra cómo se ve. «Sólo en este dispositivo» lo separa de la cuenta
 * (oscuro en el portátil de noche, claro en la pantalla de la oficina).
 */
const OPTIONS: { id: ThemeMode; label: string; hint: string; icon: LucideIcon }[] = [
    { id: 'light', label: 'Claro', hint: 'La interfaz de siempre', icon: Sun },
    { id: 'dark', label: 'Oscuro', hint: 'Superficies oscuras, menos brillo', icon: Moon },
    { id: 'system', label: 'Automático', hint: 'Como esté tu dispositivo', icon: Monitor },
];

export function AppearanceCard(): JSX.Element {
    const { mode, resolved, setMode, deviceOnly, setDeviceOnly } = useTheme();
    const impersonating = useSession((s) => Boolean(s.impersonating));

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-theme-resolved={resolved}>
            <div>
                <CardTitle>{__('Apariencia')}</CardTitle>
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {deviceOnly
                        ? __('Elige cómo se ve la app en este dispositivo.')
                        : __('Elige cómo se ve la app. Se guarda en tu cuenta y vale en todos tus dispositivos.')}
                </p>
            </div>

            <div role="radiogroup" aria-label={__('Apariencia')} className="imcrm-grid imcrm-max-w-[640px] imcrm-grid-cols-3 imcrm-gap-2 sm:imcrm-gap-3">
                {OPTIONS.map((opt) => {
                    const active = mode === opt.id;
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setMode(opt.id)}
                            data-theme-option={opt.id}
                            className={cn(
                                'imcrm-group imcrm-relative imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-rounded-xl imcrm-border imcrm-p-2 imcrm-pb-3 imcrm-text-left imcrm-transition-colors',
                                active
                                    ? 'imcrm-border-primary imcrm-bg-primary/5 imcrm-ring-1 imcrm-ring-primary'
                                    : 'imcrm-border-border imcrm-bg-card hover:imcrm-border-primary/40 hover:imcrm-bg-accent/40',
                            )}
                        >
                            <ThemeThumb mode={opt.id} />
                            <span className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-px-1">
                                <opt.icon className="imcrm-mt-0.5 imcrm-hidden imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground sm:imcrm-block" aria-hidden />
                                <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-col imcrm-gap-0.5">
                                    <span className="imcrm-text-sm imcrm-font-medium imcrm-text-foreground">{__(opt.label)}</span>
                                    <span className="imcrm-hidden imcrm-text-xs imcrm-text-muted-foreground sm:imcrm-block">{__(opt.hint)}</span>
                                </span>
                            </span>
                            {active && (
                                <span className="imcrm-absolute imcrm-right-3 imcrm-top-3 imcrm-flex imcrm-h-5 imcrm-w-5 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-bg-primary imcrm-text-primary-foreground imcrm-shadow-sm">
                                    <Check className="imcrm-h-3 imcrm-w-3" aria-hidden />
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {!impersonating && (
                <label className="imcrm-flex imcrm-w-fit imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-text-sm sm:imcrm-items-center">
                    <input type="checkbox" checked={deviceOnly} onChange={(e) => setDeviceOnly(e.target.checked)} data-testid="theme-device-only" />
                    <span className="imcrm-flex imcrm-flex-wrap imcrm-items-baseline imcrm-gap-x-2">
                        <span>{__('Sólo en este dispositivo')}</span>
                        <span className="imcrm-text-xs imcrm-text-muted-foreground">{__('Los demás siguen con el de tu cuenta')}</span>
                    </span>
                </label>
            )}
        </section>
    );
}

const PALETTE = {
    light: { page: '#f4f6f8', card: '#ffffff', line: '#dfe5ea', text: '#94a3b0' },
    dark: { page: '#121212', card: '#1f1f1f', line: '#343434', text: '#7d7d7d' },
} as const;

/** Miniatura de la app en cada tema (la automática, mitad y mitad). */
function ThemeThumb({ mode }: { mode: ThemeMode }): JSX.Element {
    return (
        <svg viewBox="0 0 120 72" className="imcrm-block imcrm-w-full imcrm-rounded-lg imcrm-border imcrm-border-border" aria-hidden focusable="false">
            {mode === 'system' ? (
                <>
                    <MiniApp tone="light" />
                    <g style={{ clipPath: 'polygon(58% 0, 100% 0, 100% 100%, 42% 100%)' }}>
                        <MiniApp tone="dark" />
                    </g>
                </>
            ) : (
                <MiniApp tone={mode} />
            )}
        </svg>
    );
}

function MiniApp({ tone }: { tone: 'light' | 'dark' }): JSX.Element {
    const c = PALETTE[tone];
    const primary = 'hsl(var(--imcrm-primary))';
    return (
        <>
            <rect width="120" height="72" fill={c.page} />
            <rect x="4" y="4" width="11" height="64" rx="3" fill={primary} opacity={tone === 'dark' ? 0.75 : 1} />
            <rect x="7" y="9" width="5" height="5" rx="1.5" fill="#fff" opacity="0.85" />
            <rect x="7" y="19" width="5" height="3" rx="1.5" fill="#fff" opacity="0.5" />
            <rect x="7" y="26" width="5" height="3" rx="1.5" fill="#fff" opacity="0.5" />
            <rect x="21" y="7" width="34" height="5" rx="2.5" fill={c.text} />
            <rect x="96" y="6" width="19" height="7" rx="3" fill={primary} />
            <rect x="21" y="18" width="94" height="50" rx="4" fill={c.card} stroke={c.line} strokeWidth="1" />
            {[28, 40, 52].map((y, i) => (
                <g key={y}>
                    <rect x="27" y={y} width={[26, 20, 30][i]} height="4" rx="2" fill={c.text} opacity="0.75" />
                    <rect x="66" y={y - 1} width="18" height="6" rx="3" fill={['#22a06b', '#e0912f', '#3b82c4'][i]} opacity="0.85" />
                    <rect x="93" y={y} width="15" height="4" rx="2" fill={c.text} opacity="0.45" />
                    {i < 2 && <rect x="21.5" y={y + 7.5} width="93" height="1" fill={c.line} />}
                </g>
            ))}
        </>
    );
}
