import { useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { SPREADSHEET_ACCEPT } from './useSpreadsheetFile';

/**
 * v0.1.526 — Elegir la planilla: con un clic o soltándola encima (antes el
 * texto lo ofrecía y soltar un archivo lo abría en la pestaña).
 */
export function FileDrop({ busy, title, hint, onFile, testId }: { busy: boolean; title: string; hint: string; onFile: (f: File) => void; testId: string }): JSX.Element {
    const [over, setOver] = useState(false);
    return (
        <label
            onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                const f = e.dataTransfer.files[0];
                if (f && !busy) onFile(f);
            }}
            className={cn(
                'imcrm-flex imcrm-cursor-pointer imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-3 imcrm-rounded-xl imcrm-border-2 imcrm-border-dashed imcrm-p-10 imcrm-text-center imcrm-transition-colors',
                'focus-within:imcrm-outline-none focus-within:imcrm-ring-2 focus-within:imcrm-ring-ring',
                over ? 'imcrm-border-primary imcrm-bg-primary/5' : 'imcrm-border-border imcrm-bg-muted/20 hover:imcrm-bg-muted/40',
                busy && 'imcrm-pointer-events-none imcrm-opacity-60',
            )}
        >
            {busy ? (
                <Loader2 className="imcrm-h-8 imcrm-w-8 imcrm-animate-spin imcrm-text-primary" aria-hidden />
            ) : (
                <FileUp className="imcrm-h-8 imcrm-w-8 imcrm-text-muted-foreground" aria-hidden />
            )}
            <span className="imcrm-text-sm imcrm-font-medium">{busy ? __('Leyendo el archivo…') : title}</span>
            <span className="imcrm-max-w-md imcrm-text-xs imcrm-text-muted-foreground">{hint}</span>
            <input
                type="file"
                aria-label={__('Elegir el archivo')}
                accept={SPREADSHEET_ACCEPT}
                data-testid={testId}
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    // Se limpia para que volver a elegir el MISMO archivo dispare el cambio.
                    e.target.value = '';
                    if (f) onFile(f);
                }}
                className="imcrm-sr-only"
                disabled={busy}
            />
        </label>
    );
}
