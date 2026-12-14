import { conversionTargetFor, type ConversionPageRuleLike, type ConversionPlatforms, type ImaginaConversionEvent } from './conversion-logic';

/**
 * v0.1.494 (ADR-S99) — Medir los clics de los botones DIRECTOS del widget de
 * contacto (WhatsApp sin «datos primero», llamar, correo, enlace). SIN Zod: lo
 * importa la página del widget, que se carga en todas las páginas del sitio y
 * tiene que ser chica. Los botones que abren algo en el panel miden con lo
 * suyo (el formulario, la agenda o la tienda).
 */

/** Lo que se dispara en el sitio con el clic de un botón directo medido. */
export interface PublicWidgetConversion {
    google_ads: string | null;
    meta_event: boolean;
    page_rules: ConversionPageRuleLike[];
    value: number | null;
    currency: string | null;
    /** v0.1.498 — ChatGPT Ads, TikTok, Microsoft Ads y LinkedIn (null = ninguna). */
    platforms?: ConversionPlatforms | null;
}

/**
 * El evento que el widget le manda al sitio con el clic: lo de la página donde
 * está (la primera regla que coincide o «en las demás páginas»), el evento
 * «Contact» de Meta y un id único por clic (Google y Meta lo usan para no
 * contarlo dos veces). Sin medición configurada igual sale (para Tag Manager).
 */
export function widgetClickEvent(
    meta: { token: string; conversion: PublicWidgetConversion | null },
    b: { id: string; type: string; label: string },
    page: string | null | undefined,
    clickId: string,
): ImaginaConversionEvent {
    const c = meta.conversion;
    const t = c ? conversionTargetFor(c, page) : { google_ads: null, meta_event: false, rule: null };
    return {
        kind: 'widget',
        id: meta.token,
        name: b.label,
        submission_id: clickId,
        value: c?.value ?? null,
        currency: c?.currency ?? null,
        button: b.id,
        button_type: b.type,
        google_ads: t.google_ads,
        meta_event: t.meta_event ? 'Contact' : null,
        rule: t.rule,
        platforms: c?.platforms ?? null,
    };
}
