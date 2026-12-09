import { ExternalLink } from 'lucide-react';
import { widgetButtonIsDirect, widgetButtonLabel, widgetButtonMeasured, type ContactWidgetConfig, type ContactWidgetOptions } from '@imagina-base/shared';

import { ConversionSettings } from '@/admin/forms/design/ConversionSettings';
import { __ } from '@/lib/i18n';

import { updateButton, widgetMeasureTarget } from './widgetEditor';
import { PanelBody, SubSection, SwitchRow } from './widgetUi';

/** El tipo de cada botón directo (debajo de su nombre, si es otro). */
const DIRECT_KIND: Partial<Record<string, string>> = { whatsapp: 'WhatsApp', call: 'Llamada', email: 'Correo', link: 'Enlace' };

/**
 * v0.1.494 (ADR-S99) — «Medición» del widget: qué botones directos cuentan
 * su clic como conversión y lo que se dispara en el sitio (el evento de Tag
 * Manager sale siempre; Google Ads, «Contact» de Meta, reglas por página y
 * valor, como en los formularios). Los botones que abren algo en el panel
 * miden con lo suyo: aquí sólo se listan con el enlace a su medición.
 */
export function WidgetMeasureEditor({
    config,
    options,
    onConfig,
}: {
    config: ContactWidgetConfig;
    options: ContactWidgetOptions;
    onConfig: (updater: (c: ContactWidgetConfig) => ContactWidgetConfig) => void;
}): JSX.Element {
    const direct = config.buttons.filter((b) => widgetButtonIsDirect(b));
    const framed = config.buttons.flatMap((b) => {
        const t = widgetMeasureTarget(b, options);
        return t ? [{ b, t }] : [];
    });
    return (
        <PanelBody testId="widget-measure" tour="widget-measure">
            <SubSection
                title={__('Qué clics cuentan')}
                hint={__('Los botones que abren WhatsApp, llaman, escriben un correo o llevan a un enlace. Cada clic le avisa a tu sitio, en la página donde aterrizó la persona.')}
            >
                {direct.length === 0 ? (
                    <p className="imcrm-text-[12px] imcrm-text-muted-foreground" data-testid="widget-measure-none">
                        {__('Este widget no tiene botones directos: todos abren un formulario, una agenda o la tienda, y miden con lo suyo.')}
                    </p>
                ) : (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-2">
                        {direct.map((b) => (
                            <SwitchRow
                                key={b.id}
                                label={widgetButtonLabel(b)}
                                hint={DIRECT_KIND[b.type] && DIRECT_KIND[b.type] !== widgetButtonLabel(b) ? __(DIRECT_KIND[b.type]!) : undefined}
                                checked={widgetButtonMeasured(b)}
                                onChange={(v) => onConfig((c) => updateButton(c, b.id, { measure: v }))}
                                testId={`widget-measure-${b.id}`}
                            />
                        ))}
                    </div>
                )}
            </SubSection>
            {direct.length > 0 && (
                <ConversionSettings kind="widget" conversion={config.conversion} onChange={(patch) => patch.conversion && onConfig((c) => ({ ...c, conversion: patch.conversion! }))} />
            )}
            {framed.length > 0 && (
                <SubSection title={__('Miden con lo suyo')} hint={__('Su conversión y de dónde llegó cada registro se configuran en cada uno.')}>
                    <ul className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="widget-measure-framed">
                        {framed.map(({ b, t }) => (
                            <li key={b.id} className="imcrm-flex imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-text-[12.5px]">
                                <span className="imcrm-min-w-0 imcrm-truncate">
                                    <span className="imcrm-font-medium">{widgetButtonLabel(b)}</span>
                                    <span className="imcrm-text-muted-foreground"> · {t.name}</span>
                                </span>
                                <a
                                    href={`/#${t.href}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="imcrm-inline-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1 imcrm-text-xs imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                                >
                                    {__('Su medición')}
                                    <ExternalLink className="imcrm-h-3 imcrm-w-3" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </SubSection>
            )}
        </PanelBody>
    );
}
