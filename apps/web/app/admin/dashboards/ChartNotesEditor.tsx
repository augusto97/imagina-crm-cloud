import { CHART_NOTE_TEXT_MAX, CHART_NOTES_MAX, zonedToday, type ChartNote } from '@imagina-base/shared';
import { Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { __ } from '@/lib/i18n';
import { browserTimeZone, getTenantTimeZone } from '@/lib/tenantFormat';

/**
 * v0.1.487 (ADR-S117, fase 4) — «Notas sobre el gráfico»: lo que pasó en una
 * fecha («lanzamos la campaña»). Salen sobre la tendencia en la app, el
 * enlace público y el PDF.
 */
export function ChartNotesEditor({ value, onChange }: { value: ChartNote[]; onChange: (next: ChartNote[]) => void }): JSX.Element {
    const set = (i: number, patch: Partial<ChartNote>): void => onChange(value.map((n, k) => (k === i ? { ...n, ...patch } : n)));
    return (
        <div className="imcrm-grid imcrm-gap-1.5" data-testid="imcrm-widget-notes">
            <Label className="imcrm-text-xs imcrm-text-muted-foreground">{__('Notas sobre el gráfico')}</Label>
            <p className="imcrm-text-[11px] imcrm-text-muted-foreground">
                {__('Marca lo que pasó en una fecha («lanzamos la campaña»). Sale sobre la línea, en el enlace público y en el PDF.')}
            </p>
            {value.map((n, i) => (
                <div key={i} className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Input
                        type="date"
                        value={n.date}
                        onChange={(e) => set(i, { date: e.target.value })}
                        className="imcrm-w-40 imcrm-shrink-0"
                        aria-label={__('Fecha de la nota')}
                        data-testid="imcrm-widget-note-date"
                    />
                    <Input
                        value={n.text}
                        maxLength={CHART_NOTE_TEXT_MAX}
                        placeholder={__('Qué pasó')}
                        onChange={(e) => set(i, { text: e.target.value })}
                        aria-label={__('Texto de la nota')}
                        data-testid="imcrm-widget-note-text"
                    />
                    <Button type="button" variant="ghost" size="icon" aria-label={__('Quitar nota')} onClick={() => onChange(value.filter((_, k) => k !== i))}>
                        <X className="imcrm-h-4 imcrm-w-4" />
                    </Button>
                </div>
            ))}
            {value.length < CHART_NOTES_MAX && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="imcrm-justify-self-start"
                    // Nace con la fecha de hoy (la de la empresa): una nota sin fecha no se guardaría.
                    onClick={() => onChange([...value, { date: zonedToday(getTenantTimeZone() ?? browserTimeZone() ?? 'UTC'), text: '' }])}
                    data-testid="imcrm-widget-note-add"
                >
                    <Plus className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Agregar nota')}
                </Button>
            )}
        </div>
    );
}
