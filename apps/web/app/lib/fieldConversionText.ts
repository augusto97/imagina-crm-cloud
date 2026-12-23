import type { FieldConvertPreview } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';
import { formatNumber } from '@/lib/tenantFormat';

/**
 * v0.1.525 — Lo que se le dice a la persona antes de convertir un campo, con
 * los números que contó el servidor («Se conservan 12 · 8 quedarán vacíos»).
 */
export interface ConversionSummary {
    /** Se pierde algo: se pide confirmación. */
    loses: boolean;
    lines: string[];
}

export function conversionSummary(preview: FieldConvertPreview, from: string, to: string): ConversionSummary {
    const { total, kept, emptied, reduced } = preview;
    const lines: string[] = [];
    if (total === 0) {
        lines.push(__('Ningún registro tiene un valor en este campo: no se pierde nada.'));
    } else if (emptied === 0) {
        lines.push(kept === 1 ? __('Se conserva el único valor guardado.') : sprintf(__('Se conservan los %s valores guardados.'), formatNumber(kept)));
    } else {
        const lost = sprintf(_n('%s quedará vacío', '%s quedarán vacíos', emptied), formatNumber(emptied));
        const shown = `${lost}${examples(preview.emptied_examples, emptied)}`;
        lines.push(
            kept === 0
                ? sprintf(__('No se conserva ninguno · %s.'), shown)
                : sprintf(_n('Se conserva %1$s · %2$s.', 'Se conservan %1$s · %2$s.', kept), formatNumber(kept), shown),
        );
    }
    if (reduced > 0) {
        lines.push(`${sprintf(reducedText(from, to, reduced), formatNumber(reduced))}${examples(preview.reduced_examples, reduced)}.`);
    }
    if (preview.partial) {
        lines.push(sprintf(__('La lista es muy grande: se revisaron los primeros %s valores.'), formatNumber(total)));
    }
    return { loses: emptied > 0 || reduced > 0 || preview.partial, lines };
}

/** « (ej.: Bogotá, Cali…)»; los puntos sólo si hay más de los que se muestran. */
function examples(values: readonly string[], count: number): string {
    if (values.length === 0) return '';
    return ` ${sprintf(__('(ej.: %s)'), `${values.join(', ')}${count > values.length ? '…' : ''}`)}`;
}

/** Qué parte pierden los que se conservan a medias. */
function reducedText(from: string, to: string, n: number): string {
    if (to === 'select') return _n('%s tiene varias opciones y se queda sólo con la primera', '%s tienen varias opciones y se quedan sólo con la primera', n);
    if (to === 'date') return _n('%s pierde la hora', '%s pierden la hora', n);
    if (to === 'phone') return _n('%s pierde el texto que acompaña al número', '%s pierden el texto que acompaña al número', n);
    if (to === 'checkbox') return _n('%s se queda sólo con Sí o No', '%s se quedan sólo con Sí o No', n);
    if (from !== 'multi_select' && (to === 'rating' || to === 'duration')) return _n('%s se redondea', '%s se redondean', n);
    return _n('%s conserva sólo una parte', '%s conservan sólo una parte', n);
}
