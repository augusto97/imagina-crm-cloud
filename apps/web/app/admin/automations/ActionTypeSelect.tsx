import { ChevronDown } from 'lucide-react';

import { IntegrationLogo } from '@/cloud/components/IntegrationLogo';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ActionMeta, ActionSpec } from '@/types/automation';

import { ActionTypeMenu } from './ActionTypeMenu';
import { actionOptionValue, actionTypeOptions, carryOverSpec, specForOption } from './actionTypeOptions';
import { actionMetaFor } from './automationMeta';

/**
 * Selector "Tipo de acción" de las tres superficies del editor (flujo, lienzo
 * y ramas de un si/sino). Cada acción de conector es su propia opción.
 *
 * v0.1.248 — era un `<select>` nativo y en Safari se veía crudo (y no podía
 * mostrar íconos ni logos). Ahora el disparador tiene la forma de los demás
 * campos y abre el MISMO menú que el «+» de agregar acción, con la elegida
 * marcada: una sola forma de elegir una acción en todo el editor.
 *
 * v0.1.524 — con `kicker`, es el renglón chico del encabezado del panel
 * («Enviar un correo ⌄»): antes el tipo se leía dos veces, una arriba y otra en
 * un recuadro que era lo primero de los ajustes.
 */
export function ActionTypeSelect({
    spec,
    actionsCatalog,
    onChange,
    exclude,
    kicker,
}: {
    spec: ActionSpec;
    actionsCatalog: ActionMeta[];
    onChange: (next: ActionSpec) => void;
    exclude?: string[];
    /** El texto corto del encabezado; sin él, un campo a todo el ancho. */
    kicker?: string;
}): JSX.Element {
    const value = actionOptionValue(spec);
    const option = actionTypeOptions(actionsCatalog, spec, { exclude }).find((o) => o.value === value);
    const connector =
        spec.type === 'connector_action'
            ? actionsCatalog.find(
                  (a) =>
                      a.connector?.connection_id === Number(spec.config.connection_id)
                      && a.connector.action_key === spec.config.action_key,
              )
            : undefined;
    const meta = actionMetaFor(spec.type);
    const Icon = meta.icon;
    const title = connector ? connector.label : (option?.label ?? spec.type);
    const subtitle = connector
        ? connector.connector!.connection_name
        : option?.group === 'unknown'
          ? __('Ya no está disponible: elige otra acción')
          : meta.description !== ''
            ? __(meta.description)
            : '';

    return (
        <ActionTypeMenu
            actionsCatalog={actionsCatalog}
            exclude={exclude}
            selectedValue={value}
            align="start"
            contentClassName={kicker ? 'imcrm-w-[300px]' : 'imcrm-w-[var(--radix-popover-trigger-width)] imcrm-min-w-[280px] imcrm-max-w-[480px]'}
            onPick={(type, config) =>
                onChange(carryOverSpec(spec, type === 'connector_action' && config ? { type, config } : specForOption(type), actionsCatalog))
            }
        >
            {kicker ? (
                <button
                    type="button"
                    aria-label={sprintf(__('Tipo de acción: %s'), kicker)}
                    title={__('Cambiar el tipo de paso')}
                    data-testid="imcrm-action-type-select"
                    data-value={value}
                    className="imcrm--ml-1 imcrm-inline-flex imcrm-max-w-full imcrm-items-center imcrm-gap-0.5 imcrm-self-start imcrm-rounded imcrm-px-1 imcrm-text-xs imcrm-leading-5 imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring data-[state=open]:imcrm-bg-accent data-[state=open]:imcrm-text-foreground"
                >
                    <span className="imcrm-truncate">{kicker}</span>
                    <ChevronDown className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
                </button>
            ) : (
                <button
                    type="button"
                    aria-label={__('Tipo de acción')}
                    data-testid="imcrm-action-type-select"
                    data-value={value}
                    className={cn(
                        'imcrm-flex imcrm-w-full imcrm-items-center imcrm-gap-2.5 imcrm-rounded-lg imcrm-border imcrm-border-input imcrm-bg-card imcrm-px-2.5 imcrm-py-2 imcrm-text-left',
                        'imcrm-shadow-imcrm-inset imcrm-transition-[border-color,box-shadow] imcrm-duration-150',
                        'hover:imcrm-border-foreground/25',
                        'focus-visible:imcrm-outline-none focus-visible:imcrm-border-primary focus-visible:imcrm-ring-4 focus-visible:imcrm-ring-primary/15',
                        'data-[state=open]:imcrm-border-primary data-[state=open]:imcrm-ring-4 data-[state=open]:imcrm-ring-primary/15',
                    )}
                >
                    {connector ? (
                        <IntegrationLogo integrationKey={connector.connector!.integration_key ?? null} size={28} />
                    ) : (
                        <span className="imcrm-flex imcrm-h-7 imcrm-w-7 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted imcrm-ring-1 imcrm-ring-border">
                            <Icon className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-foreground/70" />
                        </span>
                    )}
                    <span className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                        <span className="imcrm-truncate imcrm-text-sm imcrm-font-medium imcrm-text-foreground">{title}</span>
                        {subtitle !== '' && (
                            <span
                                className={cn(
                                    'imcrm-truncate imcrm-text-[11px] imcrm-leading-snug',
                                    option?.group === 'unknown' ? 'imcrm-text-destructive' : 'imcrm-text-muted-foreground',
                                )}
                            >
                                {subtitle}
                            </span>
                        )}
                    </span>
                    <ChevronDown className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" />
                </button>
            )}
        </ActionTypeMenu>
    );
}

/** Un paso guardado con una acción que ya no existe (o que no cabe ahí): hay que elegir otra. */
export function isTypeGone(spec: ActionSpec, actionsCatalog: ActionMeta[], exclude?: string[]): boolean {
    const value = actionOptionValue(spec);
    return actionTypeOptions(actionsCatalog, spec, { exclude }).find((o) => o.value === value)?.group === 'unknown';
}
