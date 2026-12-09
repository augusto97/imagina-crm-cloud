import { BarChart3, ExternalLink } from 'lucide-react';
import { widgetButtonIsDirect, widgetButtonMeasured, type ContactWidgetOptions, type WidgetButton } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';

import { widgetMeasureTarget } from './widgetEditor';
import { SubSection, SwitchRow } from './widgetUi';

/**
 * v0.1.494 (ADR-S99) — «Medición» dentro de cada botón. Un botón directo
 * (WhatsApp, llamar, correo, enlace) elige si su clic cuenta como conversión;
 * uno que abre algo en el panel dice que mide con su formulario, su agenda o
 * su tienda, con el enlace a esa medición (antes parecía que faltaba la
 * opción).
 */
export function WidgetButtonMeasure({
    button,
    options,
    onChange,
    onOpenMeasure,
}: {
    button: WidgetButton;
    options: ContactWidgetOptions;
    onChange: (patch: Partial<WidgetButton>) => void;
    onOpenMeasure?: () => void;
}): JSX.Element | null {
    if (widgetButtonIsDirect(button)) {
        return (
            <SubSection title={__('Medición')} testId="widget-button-measure">
                <SwitchRow
                    icon={BarChart3}
                    label={__('Contar el clic como conversión')}
                    hint={__('Cada clic le avisa a tu sitio: Tag Manager, Google Ads y el píxel de Meta.')}
                    checked={widgetButtonMeasured(button)}
                    onChange={(v) => onChange({ measure: v })}
                    testId="widget-button-measure-toggle"
                />
                {onOpenMeasure && (
                    <button type="button" onClick={onOpenMeasure} className="imcrm-self-start imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-underline" data-testid="widget-button-measure-open">
                        {__('Configurar Google Ads y Meta')}
                    </button>
                )}
            </SubSection>
        );
    }
    const target = widgetMeasureTarget(button, options);
    if (!target) return null;
    const text =
        target.kind === 'form'
            ? sprintf(__('Este botón mide con el formulario «%s»: su conversión (Tag Manager, Google Ads y Meta) y de dónde llegó cada registro se configuran en el formulario. En el widget no hace falta nada más.'), target.name)
            : target.kind === 'booking'
              ? sprintf(__('Este botón mide con la agenda «%s»: su conversión (Tag Manager, Google Ads y Meta) y de dónde llegó cada cita se configuran en la agenda. En el widget no hace falta nada más.'), target.name)
              : sprintf(__('Este botón mide con la tienda «%s»: sus eventos de compra (Tag Manager, Google Ads y Meta) se configuran en la tienda. En el widget no hace falta nada más.'), target.name);
    return (
        <SubSection title={__('Medición')} testId="widget-button-measure">
            <p className="imcrm-text-[12px] imcrm-leading-snug imcrm-text-muted-foreground" data-testid="widget-button-measure-note">
                {text}
            </p>
            <a
                href={`/#${target.href}`}
                target="_blank"
                rel="noreferrer"
                className="imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-self-start imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                data-testid="widget-button-measure-link"
            >
                {__('Abrir su medición')}
                <ExternalLink className="imcrm-h-3 imcrm-w-3" />
            </a>
        </SubSection>
    );
}
