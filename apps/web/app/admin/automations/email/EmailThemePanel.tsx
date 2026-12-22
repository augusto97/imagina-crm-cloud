import type { EmailDesign, Shadow } from '@imagina-base/shared';

import { Choice, ColorField, FontSelect, NumberField, StyleSection } from '@/components/design/DesignStyleControls';
import { __ } from '@/lib/i18n';

/** «Estilo general»: lo que vale para todo el correo. Es lo que muestra la derecha sin ningún bloque elegido. */
export function EmailThemePanel({
    design,
    onChange,
    previewingDark,
    onPreviewDark,
}: {
    design: EmailDesign;
    onChange: (patch: Partial<EmailDesign['theme']>, key: string) => void;
    previewingDark: boolean;
    onPreviewDark: (on: boolean) => void;
}): JSX.Element {
    const t = design.theme;
    const dark = t.dark ?? { enabled: false, background: '#0f1115', surface: '#1b1d22', text: '#e8eaed', muted: '#a1a7b3' };
    const setDark = (patch: Partial<typeof dark>, key: string): void => onChange({ dark: { ...dark, ...patch } }, key);
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5" data-testid="email-theme">
            <p className="imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                {__('Vale para todo el correo. Lo que cambies en un bloque (pestaña «Estilo» del bloque) manda sobre esto.')}
            </p>
            <StyleSection title={__('Colores')} defaultOpen testId="theme-colors">
                <ColorField label={__('Acento (botones y enlaces)')} value={t.accent} onChange={(v) => v && onChange({ accent: v }, 'accent')} allowEmpty={false} />
                <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                    <ColorField label={__('Fondo del correo')} value={t.surface} onChange={(v) => v && onChange({ surface: v }, 'surface')} allowEmpty={false} />
                    <ColorField label={__('Fondo de afuera')} value={t.background} onChange={(v) => v && onChange({ background: v }, 'background')} allowEmpty={false} />
                </div>
            </StyleSection>
            <StyleSection title={__('Texto')} defaultOpen testId="theme-text">
                <FontSelect label={__('Fuente del texto')} value={t.font} onChange={(f) => f && onChange({ font: f }, 'font')} medium="email" />
                <FontSelect
                    label={__('Fuente de los títulos')}
                    value={t.heading_font ?? null}
                    onChange={(f) => onChange({ heading_font: f }, 'heading_font')}
                    medium="email"
                    inheritLabel={__('La misma del texto')}
                />
                <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                    <NumberField
                        label={__('Tamaño del texto')}
                        unit="px"
                        min={11}
                        max={22}
                        value={t.font_size}
                        onChange={(v) => onChange({ font_size: v == null ? null : Math.round(v) }, 'font_size')}
                        placeholder="15"
                    />
                    <NumberField
                        label={__('Interlineado')}
                        min={1}
                        max={2.4}
                        step={0.1}
                        value={t.line_height}
                        onChange={(v) => onChange({ line_height: v }, 'line_height')}
                        placeholder="1,6"
                    />
                    <ColorField label={__('Color del texto')} value={t.text} onChange={(v) => v && onChange({ text: v }, 'text')} allowEmpty={false} />
                    <ColorField label={__('Texto secundario')} value={t.muted} onChange={(v) => v && onChange({ muted: v }, 'muted')} allowEmpty={false} />
                    <ColorField label={__('Títulos')} value={t.heading_color} onChange={(v) => onChange({ heading_color: v }, 'heading_color')} placeholder={t.text} />
                    <ColorField label={__('Enlaces del texto')} value={t.link_color} onChange={(v) => onChange({ link_color: v }, 'link_color')} placeholder={t.accent} />
                </div>
            </StyleSection>
            <StyleSection title={__('Hoja')} testId="theme-sheet">
                <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                    <NumberField
                        label={__('Ancho del correo')}
                        unit="px"
                        min={480}
                        max={720}
                        step={10}
                        value={t.width}
                        onChange={(v) => onChange({ width: v == null ? 600 : Math.round(v) }, 'width')}
                        placeholder="600"
                    />
                    <NumberField
                        label={__('Esquinas')}
                        unit="px"
                        min={0}
                        max={16}
                        value={t.radius}
                        onChange={(v) => onChange({ radius: v == null ? 0 : Math.round(v) }, 'radius')}
                        placeholder="8"
                    />
                    <NumberField
                        label={__('Margen lateral')}
                        unit="px"
                        min={8}
                        max={64}
                        value={t.content_pad}
                        onChange={(v) => onChange({ content_pad: v == null ? null : Math.round(v) }, 'content_pad')}
                        placeholder="32"
                    />
                    <NumberField
                        label={__('Aire alrededor')}
                        unit="px"
                        min={0}
                        max={80}
                        value={t.outer_pad}
                        onChange={(v) => onChange({ outer_pad: v == null ? null : Math.round(v) }, 'outer_pad')}
                        placeholder="24"
                    />
                    <NumberField
                        label={__('Borde de la hoja')}
                        unit="px"
                        min={0}
                        max={8}
                        value={t.sheet_border_width}
                        onChange={(v) => onChange({ sheet_border_width: v == null ? null : Math.round(v) }, 'sheet_border_width')}
                        placeholder="0"
                    />
                    {(t.sheet_border_width ?? 0) > 0 && (
                        <ColorField
                            label={__('Color del borde')}
                            value={t.sheet_border_color}
                            onChange={(v) => onChange({ sheet_border_color: v }, 'sheet_border_color')}
                            placeholder="#e5e7eb"
                        />
                    )}
                </div>
                <Choice<Shadow>
                    label={__('Sombra de la hoja')}
                    value={t.sheet_shadow ?? 'none'}
                    options={[
                        { value: 'none', label: __('Sin') },
                        { value: 'sm', label: __('Suave') },
                        { value: 'md', label: __('Media') },
                        { value: 'lg', label: __('Fuerte') },
                    ]}
                    onChange={(v) => onChange({ sheet_shadow: v === 'none' ? undefined : v }, 'sheet_shadow')}
                />
            </StyleSection>
            <StyleSection title={__('Modo oscuro')} defaultOpen={dark.enabled || previewingDark} modified={dark.enabled} testId="theme-dark">
                <label className="imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-text-xs" data-testid="email-dark-toggle">
                    <input
                        type="checkbox"
                        className="imcrm-mt-0.5"
                        checked={dark.enabled}
                        onChange={(e) => {
                            setDark({ enabled: e.target.checked }, 'dark.enabled');
                            if (e.target.checked) onPreviewDark(true);
                        }}
                    />
                    <span className="imcrm-flex imcrm-flex-col imcrm-gap-0.5">
                        <span className="imcrm-font-medium">{__('Usar mis colores cuando el correo se lee en modo oscuro')}</span>
                        <span className="imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                            {__('Los respetan Apple Mail y Outlook (Mac, iOS y web). Gmail aplica su propio modo oscuro siempre. Las bandas de color de los bloques conservan sus colores.')}
                        </span>
                    </span>
                </label>
                {dark.enabled && (
                    <>
                        <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-2">
                            <ColorField label={__('Fondo del correo')} value={dark.surface} onChange={(v) => v && setDark({ surface: v }, 'dark.surface')} allowEmpty={false} />
                            <ColorField label={__('Fondo de afuera')} value={dark.background} onChange={(v) => v && setDark({ background: v }, 'dark.background')} allowEmpty={false} />
                            <ColorField label={__('Texto')} value={dark.text} onChange={(v) => v && setDark({ text: v }, 'dark.text')} allowEmpty={false} />
                            <ColorField label={__('Texto secundario')} value={dark.muted} onChange={(v) => v && setDark({ muted: v }, 'dark.muted')} allowEmpty={false} />
                        </div>
                    </>
                )}
                <button
                    type="button"
                    className="imcrm-self-start imcrm-text-[11px] imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                    onClick={() => onPreviewDark(!previewingDark)}
                    data-testid="email-dark-preview"
                >
                    {previewingDark
                        ? __('Volver a la vista normal del correo')
                        : dark.enabled
                          ? __('Ver el correo como se lee en modo oscuro')
                          : __('Ver cómo lo oscurecen Gmail y Outlook')}
                </button>
            </StyleSection>
            <p className="imcrm-rounded-md imcrm-bg-muted/50 imcrm-p-2.5 imcrm-text-[11px] imcrm-leading-relaxed imcrm-text-muted-foreground">
                {__('El correo se arma con tablas y estilos en línea, el formato que entienden Gmail (web y celular), Outlook (Windows, Mac y web), Apple Mail y Yahoo. Outlook de Windows muestra las esquinas rectas.')}
            </p>
        </div>
    );
}
