import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { automationRecipes, type AutomationRecipe } from '@imagina-base/shared';
import { Bell, CalendarClock, CheckCircle2, Loader2, MessageSquare, Shuffle, Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useCreateAutomation } from '@/hooks/useAutomations';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';

const ICONS: Record<string, JSX.Element> = {
    'notify-assigned': <Bell className="imcrm-h-4 imcrm-w-4" />,
    'due-reminder': <CalendarClock className="imcrm-h-4 imcrm-w-4" />,
    'comment-notify': <MessageSquare className="imcrm-h-4 imcrm-w-4" />,
    'finished-notify': <CheckCircle2 className="imcrm-h-4 imcrm-w-4" />,
    'round-robin': <Shuffle className="imcrm-h-4 imcrm-w-4" />,
};

interface AutomationRecipesProps {
    listId: number;
    listSlug: string;
    fields: FieldEntity[];
    /** Los nombres que ya existen: una receta ya creada no se vuelve a ofrecer. */
    existingNames: readonly string[];
    /** «Sugerencias» al pie (con automatizaciones) o la lista completa del estado vacío. */
    compact?: boolean;
}

/**
 * v0.1.504 (E8) — Recetas de un clic, como las de ClickUp: salen de los
 * campos de la lista, se activan sin abrir el editor y quedan editables. La
 * que necesita elegir a alguien (repartir por turno) se crea apagada y abre
 * el editor.
 */
export function AutomationRecipes({ listId, listSlug, fields, existingNames, compact = false }: AutomationRecipesProps): JSX.Element | null {
    const recipes = useMemo(
        () => automationRecipes(fields).filter((r) => !existingNames.includes(r.automation.name)),
        [fields, existingNames],
    );
    const create = useCreateAutomation(listId);
    const toast = useToast();
    const navigate = useNavigate();
    const [busy, setBusy] = useState<string | null>(null);
    if (recipes.length === 0) return null;

    const use = async (r: AutomationRecipe): Promise<void> => {
        setBusy(r.key);
        try {
            // La receta ya es una automatización válida (lo prueban sus tests contra el esquema).
            const created = await create.mutateAsync(r.automation as unknown as Parameters<typeof create.mutateAsync>[0]);
            if (r.ready) {
                toast.success(sprintf(__('Listo: «%s» ya está activa.'), r.automation.name), __('Puedes cambiarla cuando quieras desde la lista.'));
            } else {
                navigate(`/lists/${listSlug}/automations/${created.id}`);
            }
        } catch (err) {
            toast.error(__('No se pudo crear la automatización'), err instanceof Error ? err.message : undefined);
        } finally {
            setBusy(null);
        }
    };

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-2" data-tour="automations-recipes" data-testid="automation-recipes">
            <h2 className="imcrm-flex imcrm-items-center imcrm-gap-1.5 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                <Sparkles className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-primary" aria-hidden />
                {compact ? __('Sugerencias para esta lista') : __('Empieza con un clic')}
            </h2>
            <ul className="imcrm-grid imcrm-gap-2 sm:imcrm-grid-cols-2">
                {recipes.map((r) => (
                    <li
                        key={r.key}
                        className="imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3"
                        data-testid={`automation-recipe-${r.key}`}
                    >
                        <span className="imcrm-mt-0.5 imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-primary/10 imcrm-text-primary">
                            {ICONS[r.key] ?? <Sparkles className="imcrm-h-4 imcrm-w-4" />}
                        </span>
                        <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5">
                            <span className="imcrm-text-sm imcrm-font-medium">{r.title}</span>
                            <span className="imcrm-text-xs imcrm-text-muted-foreground">{r.description}</span>
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            variant={r.ready ? 'default' : 'outline'}
                            className="imcrm-shrink-0 imcrm-gap-1.5"
                            disabled={busy !== null}
                            onClick={() => void use(r)}
                            data-testid={`automation-recipe-use-${r.key}`}
                        >
                            {busy === r.key && <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" />}
                            {r.ready ? __('Activar') : __('Configurar')}
                        </Button>
                    </li>
                ))}
            </ul>
        </section>
    );
}
