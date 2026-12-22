import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, Plus } from 'lucide-react';
import { EMAIL_TEMPLATES, emailTemplateDesign, renderEmailHtml, type EmailDesign } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';

import { EmailThumbnail } from './EmailPreviewFrame';
import { fitTemplate } from './emailSections';
import type { TagLabeler } from './emailTagNode';

/**
 * v0.1.524 — La galería de plantillas: cada una se ve como va a llegar, con el
 * color de la marca, el nombre de la empresa y los campos de ESTA lista.
 */
export function EmailTemplatesGallery({
    accent,
    company,
    fields,
    label,
    signatureHtml,
    replaces,
    onPick,
    onClose,
}: {
    accent: string | null;
    company: string;
    fields: FieldEntity[];
    label: TagLabeler;
    signatureHtml: string | null;
    /** Ya hay un correo armado: elegir una lo reemplaza (con Deshacer se vuelve). */
    replaces: boolean;
    onPick: (design: EmailDesign) => void;
    onClose: () => void;
}): JSX.Element {
    const items = useMemo(
        () =>
            EMAIL_TEMPLATES.map((t) => {
                const design = fitTemplate(emailTemplateDesign(t.key, accent), { fields, company });
                const html =
                    design.blocks.length > 0
                        ? renderEmailHtml(design, {
                              resolve: (s) => s,
                              preview: true,
                              tagLabel: label,
                              fieldLabel: (slug) => fields.find((f) => f.slug === slug)?.label ?? null,
                              signatureHtml: signatureHtml ?? `<p style="margin:0;color:#6b7280;">${__('Tu firma')}</p>`,
                          })
                        : null;
                return { ...t, design, html };
            }),
        [accent, company, fields, label, signatureHtml],
    );
    return (
        <div className="imcrm-absolute imcrm-inset-0 imcrm-z-30 imcrm-flex imcrm-flex-col imcrm-bg-background" data-testid="email-templates">
            <header className="imcrm-flex imcrm-items-center imcrm-gap-3 imcrm-border-b imcrm-border-border imcrm-px-4 imcrm-py-3">
                <div className="imcrm-mr-auto imcrm-min-w-0">
                    <Dialog.Title className="imcrm-m-0 imcrm-text-base imcrm-font-semibold">{__('Elige una plantilla')}</Dialog.Title>
                    <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">
                        {replaces ? __('Reemplaza el diseño actual. Si no te convence, vuelve atrás con Deshacer.') : __('Llega con tus campos y tu color. Después cambias lo que quieras.')}
                    </p>
                </div>
                <Button variant="ghost" size="sm" className="imcrm-shrink-0 imcrm-gap-1.5" onClick={onClose}>
                    <ArrowLeft className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                    {__('Volver al editor')}
                </Button>
            </header>
            <div className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-bg-canvas">
                <div className="imcrm-mx-auto imcrm-grid imcrm-max-w-[1240px] imcrm-grid-cols-[repeat(auto-fill,minmax(min(100%,250px),1fr))] imcrm-gap-5 imcrm-p-4 sm:imcrm-p-6">
                    {items.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => onPick(t.design)}
                            data-template={t.key}
                            className="imcrm-group imcrm-flex imcrm-flex-col imcrm-overflow-hidden imcrm-rounded-2xl imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-0 imcrm-text-left imcrm-text-foreground imcrm-shadow-imcrm-sm imcrm-transition-[transform,box-shadow,border-color] hover:-imcrm-translate-y-0.5 hover:imcrm-border-primary/50 hover:imcrm-shadow-imcrm-lg focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring motion-reduce:imcrm-transition-none"
                        >
                            <span
                                className={cn('imcrm-flex imcrm-h-[230px] imcrm-w-full imcrm-justify-center imcrm-overflow-hidden imcrm-border-b imcrm-border-border', t.html ? 'imcrm-pt-4' : 'imcrm-items-center imcrm-bg-canvas')}
                                style={t.html ? { background: t.design.theme.background } : undefined}
                            >
                                {t.html ? (
                                    <EmailThumbnail html={t.html} width={226} height={250} className="imcrm-rounded-none imcrm-border-0" crop />
                                ) : (
                                    <span className="imcrm-flex imcrm-h-14 imcrm-w-14 imcrm-items-center imcrm-justify-center imcrm-rounded-2xl imcrm-border-2 imcrm-border-dashed imcrm-border-border imcrm-text-muted-foreground group-hover:imcrm-border-primary group-hover:imcrm-text-primary">
                                        <Plus className="imcrm-h-6 imcrm-w-6" aria-hidden />
                                    </span>
                                )}
                            </span>
                            <span className="imcrm-flex imcrm-flex-col imcrm-gap-0.5 imcrm-px-4 imcrm-py-3">
                                <span className="imcrm-text-sm imcrm-font-semibold">{__(t.name)}</span>
                                <span className="imcrm-text-xs imcrm-leading-[17px] imcrm-text-muted-foreground">{__(t.description)}</span>
                            </span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}
