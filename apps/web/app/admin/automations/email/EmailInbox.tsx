import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { MergeTagInput } from '../MergeTagInput';

import type { EmailHeader } from './emailDraft';

/** Las casillas de la bandeja, más bajas que las de un panel: son renglones del correo. */
const SLIM = '[&_.imtag-editor]:!imcrm-min-h-0 [&_.imtag-editor]:!imcrm-py-[3px] [&_.imtag-add]:!imcrm-my-0';

/**
 * v0.1.524 — El correo como llega a la bandeja: quién lo manda, el asunto y el
 * renglón de vista previa. El asunto y la vista previa se escriben ahí mismo;
 * el remitente es el del paso (o el de la empresa) y se cambia allá.
 */
export function EmailInbox({
    senderName,
    senderEmail,
    accent,
    header,
    fields,
    onChange,
    real,
}: {
    senderName: string;
    senderEmail: string;
    accent: string;
    header: EmailHeader;
    fields: FieldEntity[];
    onChange: (patch: Partial<EmailHeader>, key: keyof EmailHeader) => void;
    /** Viendo los datos de un registro: el asunto ya resuelto, sin editar. */
    real: { subject: string } | null;
}): JSX.Element {
    const initial = senderName.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '@';
    return (
        <div className="imcrm-flex imcrm-shrink-0 imcrm-items-start imcrm-gap-3 imcrm-border-b imcrm-border-border imcrm-bg-card imcrm-px-4 imcrm-pb-2 imcrm-pt-3" data-testid="email-inbox">
            <span
                className="imcrm-mt-0.5 imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-full imcrm-text-sm imcrm-font-semibold"
                style={{ background: `color-mix(in srgb, ${accent} 16%, hsl(var(--imcrm-card)))`, color: `color-mix(in srgb, ${accent} 55%, hsl(var(--imcrm-foreground)))` }}
                aria-hidden
            >
                {initial}
            </span>
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col">
                <p className="imcrm-m-0 imcrm-flex imcrm-min-w-0 imcrm-items-baseline imcrm-gap-2 imcrm-text-[13px] imcrm-leading-5">
                    <span className="imcrm-shrink-0 imcrm-font-semibold imcrm-text-foreground">{senderName}</span>
                    {senderEmail && <span className="imcrm-min-w-0 imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">{senderEmail}</span>}
                    <span className="imcrm-ml-auto imcrm-shrink-0 imcrm-text-xs imcrm-text-muted-foreground">{__('Ahora')}</span>
                </p>
                {real ? (
                    <p className="imcrm-m-0 imcrm-truncate imcrm-py-1 imcrm-text-[15px] imcrm-font-semibold imcrm-leading-6 imcrm-text-foreground" data-testid="email-inbox-real">
                        {real.subject || __('(sin asunto)')}
                    </p>
                ) : (
                    <div>
                        <MergeTagInput
                            bare
                            use="text"
                            className={cn(SLIM, '[&_.imtag-editor]:imcrm-font-semibold [&_.imtag-editor]:sm:imcrm-text-[15px]')}
                            value={header.subject}
                            onChange={(subject) => onChange({ subject }, 'subject')}
                            fields={fields}
                            placeholder={__('Escribe el asunto')}
                            aria-label={__('Asunto')}
                            data-testid="email-inbox-subject"
                        />
                        <MergeTagInput
                            bare
                            use="text"
                            className={cn(SLIM, '[&_.imtag-editor]:sm:imcrm-text-[13px] [&_.imtag-editor]:imcrm-text-muted-foreground')}
                            value={header.preheader}
                            onChange={(preheader) => onChange({ preheader }, 'preheader')}
                            fields={fields}
                            placeholder={__('Texto de vista previa: lo que se lee junto al asunto en la bandeja')}
                            aria-label={__('Texto de vista previa')}
                            data-testid="email-inbox-preheader"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
