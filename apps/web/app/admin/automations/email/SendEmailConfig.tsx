import { lazy, Suspense, useContext, useLayoutEffect, useMemo, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AtSign, Loader2, Paintbrush, PenLine, Send } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import {
    emailBodyMode,
    emailDesignSchema,
    emailTemplateDesign,
    renderEmailHtml,
    type EmailBodyMode,
    type EmailDesign,
    type EmailTestResult,
} from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UserPicker } from '@/components/ui/user-picker';
import { ViewSwitch } from '@/components/ui/view-switch';
import { useSession } from '@/cloud/session';
import { useBrandingData } from '@/hooks/useBranding';
import { useEmailSignature } from '@/hooks/useEmailSignature';
import { api } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import { sanitizeHtml } from '@/lib/sanitize';
import type { FieldEntity } from '@/types/field';
import type { ActionSpec } from '@/types/automation';

import { AutomationEditorListContext } from '../config-editors';
import { EmailPdfAttachments } from '../../documents/GeneratePdfConfig';
import { MergeTagInput } from '../MergeTagInput';
import { splitTags, tagLabel } from '../mergeTagText';
import { OptionGroup, OptionRow } from '../OptionRow';
import { variableLabel } from '../canvas/stepPreview';
import { EmailThumbnail } from './EmailPreviewFrame';

const EmailDesigner = lazy(() => import('./EmailDesigner'));

/**
 * v0.1.265 — La acción «Enviar email» (ADR-S34): el CONTENIDO en tres formas
 * —diseño visual por bloques (recomendado), texto simple o HTML propio—, la
 * FIRMA como opción explícita y «Enviarme una prueba» a la casilla de quien edita.
 *
 * v0.1.524 — se arma como en un correo: Para, Asunto y el mensaje en una sola
 * tarjeta, con el diseño a la vista; la firma, los adjuntos y el remitente son
 * filas plegadas que dicen cómo están.
 */
export function SendEmailConfig({
    spec,
    onChange,
    fields,
}: {
    spec: ActionSpec;
    onChange: (next: ActionSpec) => void;
    fields: FieldEntity[];
}): JSX.Element {
    const cfg = spec.config as Record<string, unknown>;
    const str = (k: string): string => (typeof cfg[k] === 'string' ? (cfg[k] as string) : '');
    const mode = emailBodyMode(cfg);
    const listId = useContext(AutomationEditorListContext);
    const me = useSession((s) => s.user);
    const branding = useBrandingData();
    const accent = branding.data?.primary_color ?? null;
    const mySignature = useEmailSignature();
    const [designerOpen, setDesignerOpen] = useState(false);

    const set = (patch: Record<string, unknown>): void => {
        onChange({ ...spec, config: { ...cfg, ...patch } });
    };

    const design = useMemo<EmailDesign | null>(() => {
        const parsed = emailDesignSchema.safeParse(cfg.design);
        return parsed.success ? parsed.data : null;
    }, [cfg.design]);

    const includeSignature = Boolean(cfg.include_signature);
    const signatureUserId = Number(cfg.signature_user_id) || null;
    const signatureIsMine = signatureUserId !== null && signatureUserId === me?.id;
    const signatureHtml = includeSignature && signatureIsMine ? (mySignature.data ?? '') || null : null;
    const signatureHint = !includeSignature
        ? __('La firma está apagada. Actívala en «Firma» (debajo del contenido) para que aparezca aquí.')
        : signatureIsMine
          ? signatureHtml
              ? __('Aquí va tu firma. Cámbiala en Ajustes → Firma de email.')
              : __('Todavía no cargaste tu firma: hazlo en Ajustes → Firma de email.')
          : __('Aquí va la firma de la persona elegida en «Firma». Para verla, usa «Con datos».');

    const setMode = (next: EmailBodyMode): void => {
        if (next === mode) return;
        // Sin un diseño todavía, el paso cambia recién al aplicarlo: cancelar lo
        // dejaba en «diseño» sin nada adentro y la automatización no se guardaba.
        if (next === 'design' && !design) setDesignerOpen(true);
        else set({ body_mode: next, is_html: next === 'html' });
    };

    const thumbHtml = useMemo(
        () =>
            design
                ? renderEmailHtml(design, {
                      // Las variables, por su nombre: `{{cliente}}` no le dice nada a quien lo lee.
                      resolve: (t) => splitTags(t).map((x) => ('raw' in x ? tagLabel(x.raw, fields, new Map(), (body) => variableLabel(body, fields)) : x.text)).join(''),
                      preview: true,
                      fieldLabel: (slug) => fields.find((f) => f.slug === slug)?.label ?? null,
                      signatureHtml,
                      appendSignature: Boolean(signatureHtml),
                  })
                : '',
        [design, fields, signatureHtml],
    );

    const cc = str('cc');
    const bcc = str('bcc');
    const [copies, setCopies] = useState(cc !== '' || bcc !== '');
    const sender = [str('from_name'), str('from_email')].filter(Boolean).join(' · ');
    const pdfs = Array.isArray(cfg.pdf_templates) ? (cfg.pdf_templates as unknown[]).map(Number).filter((n) => n > 0) : [];

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div
                className="imcrm-divide-y imcrm-divide-border imcrm-overflow-hidden imcrm-rounded-lg imcrm-border imcrm-border-input imcrm-bg-card imcrm-shadow-imcrm-sm"
                data-testid="email-content"
            >
                <ComposerRow
                    label={__('Para')}
                    end={
                        !copies && (
                            <button
                                type="button"
                                onClick={() => setCopies(true)}
                                className="imcrm-shrink-0 imcrm-rounded imcrm-px-1.5 imcrm-py-1 imcrm-text-xs imcrm-text-muted-foreground hover:imcrm-bg-accent hover:imcrm-text-foreground focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
                                aria-label={__('Agregar copia y copia oculta')}
                                data-testid="email-copies"
                            >
                                {__('Cc / Cco')}
                            </button>
                        )
                    }
                >
                    <MergeTagInput bare use="email" aria-label={__('Para')} placeholder={__('Un correo o un campo')} value={str('to')} onChange={(v) => set({ to: v })} fields={fields} data-testid="email-to" />
                </ComposerRow>
                {copies && (
                    <>
                        <ComposerRow label={__('Cc')}>
                            <MergeTagInput bare use="email" aria-label={__('Con copia')} placeholder={__('Varios, separados por coma')} value={cc} onChange={(v) => set({ cc: v })} fields={fields} />
                        </ComposerRow>
                        <ComposerRow label={__('Cco')}>
                            <MergeTagInput bare use="email" aria-label={__('Con copia oculta')} placeholder={__('Nadie más los ve')} value={bcc} onChange={(v) => set({ bcc: v })} fields={fields} />
                        </ComposerRow>
                    </>
                )}
                <ComposerRow label={__('Asunto')}>
                    <MergeTagInput bare use="text" aria-label={__('Asunto')} placeholder={__('Hola {{nombre}}')} value={str('subject')} onChange={(v) => set({ subject: v })} fields={fields} data-testid="email-subject" />
                </ComposerRow>

                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2.5 imcrm-p-3">
                    <ViewSwitch<EmailBodyMode>
                        fill
                        label={__('Formato del correo')}
                        value={mode}
                        testId="email-mode"
                        options={[
                            { value: 'design', label: __('Diseño visual') },
                            { value: 'text', label: __('Texto') },
                            { value: 'html', label: __('HTML') },
                        ]}
                        onChange={setMode}
                    />
                    {mode === 'design' &&
                        (design ? (
                            <DesignPreview html={thumbHtml} onOpen={() => setDesignerOpen(true)} />
                        ) : (
                            <Button type="button" variant="outline" size="sm" className="imcrm-gap-1.5 imcrm-self-start" onClick={() => setDesignerOpen(true)}>
                                <Paintbrush className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Diseñar el correo')}
                            </Button>
                        ))}
                    {mode === 'text' && (
                        <MergeTagInput bare rows={6} use="text" aria-label={__('Mensaje')} placeholder={__('Escribe tu mensaje…')} value={str('body')} onChange={(v) => set({ body: v })} fields={fields} data-testid="email-body" />
                    )}
                    {mode === 'html' && (
                        <>
                            <MergeTagInput rows={8} use="text" className="imcrm-font-mono" aria-label={__('HTML del correo')} placeholder={'<p style="margin:0">Hola</p>'} value={str('body')} onChange={(v) => set({ body: v })} fields={fields} data-testid="email-body" />
                            <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">
                                {__('Para Outlook y Gmail usa tablas y estilos en línea (style="…"). Con «Diseño visual» eso se hace solo.')}
                            </p>
                        </>
                    )}
                </div>
            </div>

            <OptionGroup>
                <SignatureSection include={includeSignature} userId={signatureUserId} meId={me?.id ?? null} mySignature={mySignature.data ?? ''} mode={mode} onChange={(patch) => set(patch)} />
                <EmailPdfAttachments value={pdfs} onChange={(ids) => set({ pdf_templates: ids })} fields={fields} />
                <OptionRow icon={AtSign} title={__('Remitente')} summary={sender !== '' ? sender : __('El de la empresa')} on={sender !== ''} testId="email-sender">
                    <Field label={__('Nombre')}>
                        {(id) => <Input id={id} autoComplete="off" data-1p-ignore data-lpignore="true" placeholder={__('El de la empresa')} value={str('from_name')} onChange={(e) => set({ from_name: e.target.value })} />}
                    </Field>
                    <Field label={__('Correo')}>
                        {(id) => (
                            <Input id={id} autoComplete="off" data-1p-ignore data-lpignore="true" inputMode="email" placeholder="ventas@empresa.com" value={str('from_email')} onChange={(e) => set({ from_email: e.target.value })} />
                        )}
                    </Field>
                </OptionRow>
            </OptionGroup>

            <TestEmail config={cfg} listId={listId} myEmail={me?.email ?? ''} />

            {designerOpen && (
                <Suspense fallback={null}>
                    <EmailDesigner
                        open={designerOpen}
                        onOpenChange={setDesignerOpen}
                        value={design ?? emailTemplateDesign('blank', accent)}
                        startWithTemplates={!design}
                        onApply={(d, header) => set({ body_mode: 'design', is_html: false, design: d, ...header })}
                        fields={fields}
                        actionConfig={cfg}
                        listId={listId}
                        subject={str('subject')}
                        preheader={str('preheader')}
                        signatureHtml={signatureHtml}
                        signatureHint={signatureHint}
                        brandAccent={accent}
                    />
                </Suspense>
            )}
        </div>
    );
}

/** Un renglón de la cabecera del correo: la etiqueta a la izquierda y la casilla sin marco. */
function ComposerRow({ label, end, children }: { label: string; end?: React.ReactNode; children: React.ReactNode }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-items-start imcrm-gap-2 imcrm-pl-3 imcrm-pr-1 focus-within:imcrm-bg-primary/[0.04]">
            <span className="imcrm-w-12 imcrm-shrink-0 imcrm-pt-2 imcrm-text-[13px] imcrm-leading-5 imcrm-text-muted-foreground" aria-hidden>
                {label}
            </span>
            <div className="imcrm-min-w-0 imcrm-flex-1">{children}</div>
            {end && <div className="imcrm-flex imcrm-min-h-9 imcrm-items-center">{end}</div>}
        </div>
    );
}

const PREVIEW_HEIGHT = 230;

/** El correo como va quedando, a todo el ancho: tocarlo abre el editor. */
function DesignPreview({ html, onOpen }: { html: string; onOpen: () => void }): JSX.Element {
    const ref = useRef<HTMLButtonElement | null>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const read = (): void => setWidth(el.clientWidth);
        read();
        const seen = new ResizeObserver(read);
        seen.observe(el);
        return () => seen.disconnect();
    }, []);
    return (
        <button
            ref={ref}
            type="button"
            onClick={onOpen}
            className="imcrm-group imcrm-relative imcrm-block imcrm-w-full imcrm-overflow-hidden imcrm-rounded-md imcrm-text-left focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring"
            style={{ height: PREVIEW_HEIGHT }}
            data-testid="email-design-thumb"
        >
            {width > 0 && <EmailThumbnail html={html} width={width} height={PREVIEW_HEIGHT} />}
            <span className="imcrm-absolute imcrm-bottom-2.5 imcrm-right-2.5 imcrm-inline-flex imcrm-h-8 imcrm-items-center imcrm-gap-1.5 imcrm-rounded-md imcrm-bg-primary imcrm-px-3 imcrm-text-[13px] imcrm-font-medium imcrm-text-primary-foreground imcrm-shadow-imcrm-md group-hover:imcrm-bg-primary/90">
                <Paintbrush className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                {__('Editar diseño')}
            </span>
        </button>
    );
}

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }): JSX.Element {
    const id = useId();
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1">
            <Label htmlFor={id} className="imcrm-text-xs imcrm-text-muted-foreground">
                {label}
            </Label>
            {children(id)}
        </div>
    );
}

function SignatureSection({
    include,
    userId,
    meId,
    mySignature,
    mode,
    onChange,
}: {
    include: boolean;
    userId: number | null;
    meId: number | null;
    mySignature: string;
    mode: EmailBodyMode;
    onChange: (patch: Record<string, unknown>) => void;
}): JSX.Element {
    const isMine = userId !== null && userId === meId;
    return (
        <OptionRow icon={PenLine} title={__('Firma')} summary={!include ? __('Apagada') : isMine ? __('La tuya') : userId !== null ? __('De otra persona') : __('Falta elegir de quién')} on={include} testId="email-signature">
            <label className="imcrm-flex imcrm-cursor-pointer imcrm-items-start imcrm-gap-2 imcrm-text-[13px]">
                <input
                    type="checkbox"
                    className="imcrm-mt-0.5"
                    checked={include}
                    onChange={(e) =>
                        onChange({
                            include_signature: e.target.checked,
                            ...(e.target.checked && userId === null && meId !== null ? { signature_user_id: meId } : {}),
                        })
                    }
                />
                <span className="imcrm-flex imcrm-flex-col">
                    {__('Agregar la firma al final del correo')}
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {mode === 'design'
                            ? __('Va al final, o donde pongas el bloque «Firma» en el diseño.')
                            : mode === 'text'
                              ? __('En un correo de texto la firma va sin formato (sin imágenes ni colores).')
                              : __('Se agrega debajo de tu HTML.')}
                    </span>
                </span>
            </label>
            {include && (
                <>
                    <UserPicker value={userId} onChange={(id) => onChange({ signature_user_id: id })} showAssignMe placeholder={__('Firma de…')} />
                    {isMine &&
                        (mySignature.trim() ? (
                            <div className="imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-white imcrm-p-2.5 imcrm-text-[13px] imcrm-text-neutral-800">
                                <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(mySignature) }} />
                            </div>
                        ) : (
                            <p className="imcrm-m-0 imcrm-text-xs imcrm-text-[hsl(var(--imcrm-warning-ink))]">{__('Todavía no cargaste tu firma: el correo saldría sin firma.')}</p>
                        ))}
                    <Link to="/settings?s=firma" target="_blank" className="imcrm-w-fit imcrm-text-xs imcrm-text-primary hover:imcrm-underline">
                        {isMine ? __('Editar mi firma') : __('Cada persona edita su firma en Ajustes → Firma de email')}
                    </Link>
                </>
            )}
        </OptionRow>
    );
}

function TestEmail({ config, listId, myEmail }: { config: Record<string, unknown>; listId: number | undefined; myEmail: string }): JSX.Element {
    const [result, setResult] = useState<EmailTestResult | null>(null);
    const run = useMutation({
        mutationFn: async (): Promise<EmailTestResult> => {
            const res = await api.post<EmailTestResult>(`/lists/${listId ?? 0}/automations/test-email`, { config, send: true });
            return res.data;
        },
        onSuccess: setResult,
        onError: (err: unknown) =>
            setResult({
                subject: '',
                html: null,
                text: null,
                sample_record_id: null,
                sent_to: null,
                error: err instanceof Error ? err.message : String(err),
                signature_note: null,
            }),
    });
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
            <Button type="button" variant="outline" className="imcrm-w-full imcrm-gap-2" disabled={run.isPending} onClick={() => run.mutate()} data-testid="email-send-test">
                {run.isPending ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" /> : <Send className="imcrm-h-3.5 imcrm-w-3.5" />}
                {__('Enviarme una prueba')}
            </Button>
            <p className="imcrm-m-0 imcrm-text-xs imcrm-text-muted-foreground">
                {sprintf(__('Llega a %s con los datos del último registro.'), myEmail || __('tu correo'))}
            </p>
            {result && (
                <p
                    role="status"
                    className={
                        result.error
                            ? 'imcrm-rounded-md imcrm-bg-destructive/10 imcrm-p-2 imcrm-text-xs imcrm-text-destructive'
                            : 'imcrm-rounded-md imcrm-bg-emerald-500/10 imcrm-p-2 imcrm-text-xs imcrm-text-emerald-800 dark:imcrm-text-emerald-300'
                    }
                >
                    {result.error
                        ? result.error
                        : `${__('Prueba enviada a')} ${result.sent_to}${result.sample_record_id ? ` (${__('registro')} #${result.sample_record_id})` : ''}.${result.attachments && result.attachments.length > 0 ? ` ${__('Adjuntos')}: ${result.attachments.map((a) => `${a.filename} (${Math.max(1, Math.round(a.bytes / 1024))} KB)`).join(', ')}.` : ''}${result.signature_note ? ` ${result.signature_note}` : ''}`}
                </p>
            )}
        </div>
    );
}
