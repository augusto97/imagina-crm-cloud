import { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Settings2 } from 'lucide-react';

import { copyText } from '@/lib/copyText';
import { __ } from '@/lib/i18n';

interface PublicShareBannerProps {
    /** «Esta lista se comparte en la web…». */
    text: string;
    /** El enlace público (sin él, sólo «Ajustes»). */
    url: string | null;
    onSettings?: () => void;
}

/**
 * v0.1.503 (K11) — La franja que avisa «esto es público», como la de ClickUp
 * en un documento compartido: que nadie se lleve un susto por una lista o un
 * tablero que cualquiera con el enlace puede ver. Con Ver, Copiar y Ajustes.
 */
export function PublicShareBanner({ text, url, onSettings }: PublicShareBannerProps): JSX.Element {
    const [copied, setCopied] = useState(false);
    const copy = async (): Promise<void> => {
        if (!url) return;
        try {
            await copyText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            /* sin permiso de portapapeles: el enlace sigue en «Ver» */
        }
    };
    const btn = 'imcrm-tap imcrm-inline-flex imcrm-items-center imcrm-gap-1 imcrm-rounded-md imcrm-border imcrm-border-white/40 imcrm-px-2 imcrm-py-0.5 imcrm-text-[11px] imcrm-font-medium hover:imcrm-bg-white/15';
    return (
        <div
            className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2 imcrm-rounded-lg imcrm-bg-teal-700 imcrm-px-3 imcrm-py-1.5 imcrm-text-xs imcrm-text-white dark:imcrm-bg-teal-800"
            role="status"
            data-tour="public-share-banner"
            data-testid="public-share-banner"
        >
            <Globe className="imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
            {/* En el celular el texto ocupa su propio renglón y los botones bajan. */}
            <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-basis-[calc(100%-2rem)] sm:imcrm-basis-0">{text}</span>
            {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className={btn}>
                    <ExternalLink className="imcrm-h-3 imcrm-w-3" aria-hidden />
                    {__('Ver')}
                </a>
            )}
            {url && (
                <button type="button" onClick={() => void copy()} className={btn}>
                    {copied ? <Check className="imcrm-h-3 imcrm-w-3" aria-hidden /> : <Copy className="imcrm-h-3 imcrm-w-3" aria-hidden />}
                    {copied ? __('Copiado') : __('Copiar enlace')}
                </button>
            )}
            {onSettings && (
                <button type="button" onClick={onSettings} className={btn}>
                    <Settings2 className="imcrm-h-3 imcrm-w-3" aria-hidden />
                    {__('Ajustes')}
                </button>
            )}
        </div>
    );
}
