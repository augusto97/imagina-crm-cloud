import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import {
    useEmailSignature,
    useUpdateEmailSignature,
} from '@/hooks/useEmailSignature';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { CardTitle } from '@/components/ui/card';
import { __ } from '@/lib/i18n';
import { sanitizeHtml } from '@/lib/sanitize';
import { ViewSwitch } from '@/components/ui/view-switch';

import { SignatureEditor } from './SignatureEditor';

/**
 * Card en Settings para que el usuario edite su firma de email.
 *
 * Persistida en `users.email_signature` (per-usuario; cada uno ve la
 * suya) vía `GET/PATCH /me/email-signature`. Se acepta HTML básico —
 * el preview lo pasa por `sanitizeHtml` y el mail sale como HTML.
 *
 * v0.1.265 (ADR-S34) — se edita en VISUAL (como en Gmail) o en HTML, y se
 * incluye en los correos de las automatizaciones con la opción «Agregar la
 * firma al final del correo» de la acción «Enviar email».
 */
export function EmailSignatureCard(): JSX.Element {
    const query = useEmailSignature();
    const update = useUpdateEmailSignature();
    const toast = useToast();

    const [draft, setDraft] = useState('');
    const [dirty, setDirty] = useState(false);
    const [mode, setMode] = useState<'visual' | 'html'>('visual');
    // v0.1.525 — cambiar de sección con la firma a medias pregunta antes.
    useUnsavedChangesGuard(dirty, __('Tu firma tiene cambios sin guardar. Si sales ahora, se pierden.'));

    useEffect(() => {
        if (query.data !== undefined && !dirty) {
            setDraft(query.data);
            // Una firma armada a mano con tablas o bloques con estilo: el
            // editor visual la simplificaría al tocarla → abre en HTML.
            if (/<(table|div|td|font|center)\b/i.test(query.data)) setMode('html');
        }
    }, [query.data, dirty]);

    const save = async (): Promise<void> => {
        try {
            await update.mutateAsync(draft);
            setDirty(false);
            toast.success(__('Firma guardada'));
        } catch (err) {
            if (err instanceof Error) toast.error(__('No se pudo guardar la firma'), err.message);
        }
    };

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div>
                <CardTitle>{__('Firma de email')}</CardTitle>
                <p className="imcrm-text-sm imcrm-text-muted-foreground">
                    {__(
                        'Tu firma aparece al final de los correos de las automatizaciones que tengan activada la opción «Agregar la firma al final del correo» (en la acción «Enviar email»). Puedes escribirla como en Gmail o pegar HTML.',
                    )}
                </p>
            </div>

            <div className="imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-4">
                {query.isLoading ? (
                    <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                        <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                        {__('Cargando…')}
                    </div>
                ) : (
                    <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                        <div className="imcrm-flex imcrm-justify-end">
                            <ViewSwitch<'visual' | 'html'>
                                label={__('Forma de editar la firma')}
                                value={mode}
                                options={[
                                    { value: 'visual', label: __('Visual') },
                                    { value: 'html', label: __('HTML') },
                                ]}
                                onChange={setMode}
                            />
                        </div>
                        {mode === 'visual' ? (
                            <SignatureEditor
                                value={draft}
                                onChange={(html) => {
                                    if (html === draft) return;
                                    setDraft(html);
                                    setDirty(true);
                                }}
                            />
                        ) : (
                            <Textarea
                                rows={6}
                                value={draft}
                                onChange={(e) => {
                                    setDraft(e.target.value);
                                    setDirty(true);
                                }}
                                placeholder={__(
                                    '<p>Saludos,</p>\n<p><strong>Tu nombre</strong><br/>Empresa · sitio.com</p>',
                                )}
                                className="imcrm-font-mono imcrm-text-xs"
                            />
                        )}

                        {draft.trim() !== '' && (
                            <div className="imcrm-rounded imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-muted/30 imcrm-p-3">
                                <div className="imcrm-mb-1 imcrm-text-[10px] imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">
                                    {__('Vista previa')}
                                </div>
                                { }
                                <div
                                    className="imcrm-text-sm"
                                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(draft) }}
                                />
                            </div>
                        )}

                        <div className="imcrm-flex imcrm-justify-end imcrm-gap-2">
                            {dirty && (
                                <Button
                                    variant="ghost"
                                    onClick={() => {
                                        setDraft(query.data ?? '');
                                        setDirty(false);
                                    }}
                                >
                                    {__('Descartar')}
                                </Button>
                            )}
                            <Button
                                onClick={() => void save()}
                                disabled={!dirty || update.isPending}
                                className="imcrm-gap-2"
                            >
                                {update.isPending ? (
                                    <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                                ) : (
                                    <Save className="imcrm-h-4 imcrm-w-4" />
                                )}
                                {__('Guardar firma')}
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
