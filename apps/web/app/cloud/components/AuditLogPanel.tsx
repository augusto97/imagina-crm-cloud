import { useQuery } from '@tanstack/react-query';
import { History, ShieldAlert } from 'lucide-react';

import type { AuditEntry } from '@imagina-base/shared';

import { api, activeMembership, useSession } from '@/cloud/session';
import { Badge } from '@/components/ui/badge';
import { __ } from '@/lib/i18n';
import { formatDateTimeStr } from '@/lib/tenantFormat';

/**
 * v0.1.114 — "Registro de actividad": bitácora de las acciones
 * ADMINISTRATIVAS del workspace (quién borró una lista o un campo, quién tocó
 * los permisos, quién publicó una lista al mundo, quién movió miembros o
 * cambió plan/SMTP/dominio).
 *
 * Los cambios de REGISTROS siguen viéndose en la actividad de cada ficha —
 * esto es la capa de arriba, la que antes no dejaba ningún rastro.
 */

/** Acción → frase en español + si es destructiva (se marca en rojo). */
const ACTION_META: Record<string, { text: string; danger?: boolean }> = {
    'list.create': { text: 'creó la lista' },
    'list.delete': { text: 'borró la lista', danger: true },
    'list.duplicate': { text: 'duplicó una lista como' },
    // A14 — duplicados.
    'list.duplicates': { text: 'cambió cómo se reconocen los duplicados en' },
    'records.merge': { text: 'fusionó registros duplicados en', danger: true },
    'template.create': { text: 'guardó la plantilla' },
    'template.delete': { text: 'borró la plantilla', danger: true },
    'template.apply': { text: 'creó desde una plantilla la lista' },
    // F7 — bienvenida de una empresa nueva.
    'onboarding.ai_request': { text: 'aceptó enviar la descripción de su negocio a la IA para armar el espacio' },
    'onboarding.apply': { text: 'armó el espacio con la bienvenida:' },
    'onboarding.samples_delete': { text: 'borró los datos de ejemplo de' },
    // v0.1.339 — crear listas desde un archivo.
    'file_import.ai_request': { text: 'aceptó enviar un resumen protegido de un archivo a la IA para armar la lista' },
    'file_import.apply': { text: 'creó desde un archivo' },
    'airtable_import.apply': { text: 'importó de Airtable' },
    // v0.1.341 — sugerencias por lista.
    'list_suggestions.ai_request': { text: 'aceptó enviar un resumen protegido de la lista a la IA para pedir sugerencias de' },
    'list_suggestion.apply': { text: 'aplicó la sugerencia' },
    'list_suggestions.mode': { text: 'cambió las sugerencias de las listas a' },
    // C6 — plantillas de registro (y de checklist) de una lista.
    'record_template.create': { text: 'creó la plantilla de registro' },
    'record_template.update': { text: 'cambió la plantilla de registro' },
    'record_template.delete': { text: 'borró la plantilla de registro', danger: true },
    'dashboard_template.create': { text: 'guardó la plantilla de dashboard' },
    'dashboard_template.delete': { text: 'borró la plantilla de dashboard', danger: true },
    'dashboard_template.apply': { text: 'creó desde una plantilla el dashboard' },
    'automation_template.create': { text: 'guardó la plantilla de automatización' },
    'automation_template.delete': { text: 'borró la plantilla de automatización', danger: true },
    'list.permissions': { text: 'cambió los permisos de' },
    'list.features': { text: 'cambió las funciones de la lista' },
    'list.public_enable': { text: 'publicó al público la lista', danger: true },
    'form.publish': { text: 'publicó el formulario', danger: true },
    'form.unpublish': { text: 'dejó de publicar el formulario' },
    'form.regenerate_link': { text: 'cambió la dirección del formulario' },
    'form.delete': { text: 'eliminó el formulario', danger: true },
    'form.duplicate': { text: 'duplicó un formulario como' },
    'booking.publish': { text: 'publicó la agenda de citas', danger: true },
    'booking.unpublish': { text: 'dejó de publicar la agenda de citas' },
    'booking.regenerate_link': { text: 'cambió la dirección de la agenda de citas' },
    'booking.delete': { text: 'eliminó la agenda de citas', danger: true },
    'widget.create': { text: 'creó el widget de contacto' },
    'automation.webhook_secret': { text: 'cambió el secreto del webhook de la automatización' },
    'automation.ai_draft': { text: 'le pidió a la IA que armara o cambiara una automatización de la lista' },
    'widget.publish': { text: 'publicó el widget de contacto' },
    'widget.unpublish': { text: 'dejó de publicar el widget de contacto' },
    'widget.regenerate_link': { text: 'cambió el código del widget de contacto' },
    'widget.delete': { text: 'eliminó el widget de contacto', danger: true },
    'shop.create': { text: 'creó la tienda' },
    'shop.publish': { text: 'publicó la tienda', danger: true },
    'shop.unpublish': { text: 'dejó de publicar la tienda' },
    'shop.regenerate_link': { text: 'cambió la dirección de la tienda' },
    'shop.delete': { text: 'eliminó la tienda', danger: true },
    'shop.mark_paid': { text: 'marcó como pagado un pedido de la tienda' },
    'shop.variants_create': { text: 'creó variantes de un producto de la tienda' },
    'shop.kind_column': { text: 'creó una columna de tipo o descarga en el catálogo de la tienda' },
    'shop.unit_columns': { text: 'creó las columnas de unidades de venta en el catálogo de la tienda' },
    'shop.domain_change': { text: 'cambió el dominio de una tienda' },
    'shop.domain_verified': { text: 'verificó el dominio de una tienda' },
    'shop.origin_columns': { text: 'agregó las columnas de origen a los pedidos de la tienda' },
    'shop.resend_downloads': { text: 'volvió a mandar las descargas de un pedido de la tienda' },
    'shop.coupon_create': { text: 'creó un cupón de la tienda' },
    'shop.coupon_update': { text: 'cambió un cupón de la tienda' },
    'shop.coupon_delete': { text: 'eliminó un cupón de la tienda', danger: true },
    'shop.suspend': { text: 'suspendió la tienda (plataforma)', danger: true },
    'shop.unsuspend': { text: 'reactivó la tienda (plataforma)' },
    'booking.approve': { text: 'aprobó la cita' },
    'booking.decline': { text: 'rechazó la cita' },
    'booking.mark_paid': { text: 'marcó como pagada la cita' },
    'form.captcha_on': { text: 'activó la verificación anti-robots en el formulario' },
    'public_theme.create': { text: 'guardó el tema de diseño' },
    'public_theme.update': { text: 'cambió el tema de diseño' },
    'public_theme.delete': { text: 'borró el tema de diseño', danger: true },
    'public_theme.default': { text: 'eligió como tema por defecto de los formularios' },
    'form.captcha_off': { text: 'quitó la verificación anti-robots del formulario', danger: true },
    'workspace.captcha_change': { text: 'cambió las llaves de captcha:' },
    'workspace.portal_password_on': { text: 'permitió entrar al portal con contraseña', danger: true },
    'workspace.portal_password_off': { text: 'quitó la entrada al portal con contraseña' },
    'list.public_disable': { text: 'despublicó la lista' },
    // v0.1.292 (ADR-S50) — tableros hacia afuera.
    'dashboard.public_enable': { text: 'publicó con un enlace público el tablero', danger: true },
    'dashboard.public_disable': { text: 'dejó de publicar el tablero' },
    'dashboard.public_regenerate': { text: 'cambió la dirección pública del tablero' },
    'dashboard.subscription_create': { text: 'programó un envío por correo del tablero', danger: true },
    'dashboard.subscription_update': { text: 'cambió un envío por correo del tablero' },
    'dashboard.subscription_delete': { text: 'eliminó un envío por correo del tablero' },
    // v0.1.464 (J1) — informes.
    'report.create': { text: 'creó el informe' },
    'report.update': { text: 'cambió el informe' },
    'report.delete': { text: 'eliminó el informe', danger: true },
    'report.duplicate': { text: 'duplicó el informe' },
    'report.subscription_create': { text: 'programó un envío por correo del informe', danger: true },
    'report.subscription_update': { text: 'cambió un envío por correo del informe' },
    'report.subscription_delete': { text: 'eliminó un envío por correo del informe' },
    'subscriptions.import': { text: 'importó suscripciones de Mercado Pago' },
    'subscriptions.import_auto': { text: 'cambió si las suscripciones nuevas de Mercado Pago llegan solas' },
    'field.delete': { text: 'borró el campo', danger: true },
    'field.type_change': { text: 'cambió el tipo del campo', danger: true },
    'member.add': { text: 'agregó al workspace a' },
    // C1 — equipos.
    'team.create': { text: 'creó el equipo' },
    'team.update': { text: 'cambió el equipo' },
    'team.delete': { text: 'borró el equipo', danger: true },
    // C2 — roles propios.
    'role.create': { text: 'creó el rol' },
    'role.update': { text: 'cambió el rol' },
    'role.delete': { text: 'borró el rol', danger: true },
    // C3 — invitados externos.
    'guest.share_list': { text: 'compartió con un invitado la lista', danger: true },
    'guest.share_record': { text: 'compartió con un invitado el registro', danger: true },
    'guest.level_change': { text: 'cambió el acceso del invitado' },
    'guest.unshare': { text: 'le quitó el acceso al invitado' },
    'guest.remove': { text: 'quitó al invitado', danger: true },
    'guest.promote': { text: 'pasó a miembro al invitado' },
    'member.invite_resend': { text: 'reenvió la invitación a' },
    // SEC-46 — el operador de la plataforma (soporte) quitó el segundo factor.
    'user.two_factor_reset': { text: 'quitó la verificación en dos pasos de', danger: true },
    'member.role_change': { text: 'cambió el rol de' },
    // B2 — capacidad de una persona en la carga de trabajo.
    'workload.capacity': { text: 'cambió la capacidad de trabajo de' },
    'member.remove': { text: 'quitó del workspace a', danger: true },
    'billing.plan_change': { text: 'cambió el plan' },
    'billing.lapse_to_trial': { text: 'pasó al plan de prueba por no renovar' },
    'workspace.smtp_change': { text: 'cambió el correo (SMTP)' },
    'workspace.business_hours_change': { text: 'cambió el horario laboral' },
    'workspace.mail_account_change': { text: 'cambió la cuenta de envío del correo' },
    'workspace.storage_change': { text: 'cambió dónde se guardan los archivos' },
    'workspace.storage_move': { text: 'movió archivos de almacenamiento' },
    'workspace.domain_change': { text: 'cambió el dominio' },
    'workspace.domain_verified': { text: 'verificó el dominio' },
    'workspace.portal_domain_change': { text: 'cambió el dominio del portal' },
    'workspace.portal_domain_verified': { text: 'verificó el dominio del portal' },
    'import.run': { text: 'importó datos a' },
    'document.reissue': { text: 'anuló y volvió a emitir el documento', danger: true },
    'store_sync.create': { text: 'activó la sincronización de la tienda' },
    'store_sync.migrate': { text: 'reorganizó las listas de la tienda (variaciones y líneas como subtareas)' },
    'store_sync.update': { text: 'cambió la sincronización de la tienda' },
    'store_sync.delete': { text: 'desactivó la sincronización de la tienda', danger: true },
    'store_sync.map_meta': { text: 'trajo un campo de la tienda a' },
    // v0.1.333 — sitios WordPress.
    'site_sync.create': { text: 'activó la sincronización del sitio' },
    'site_sync.update': { text: 'cambió la sincronización del sitio' },
    'site_sync.delete': { text: 'desactivó la sincronización del sitio', danger: true },
    'site_sync.map_column': { text: 'trajo una columna del sitio a' },
    // D3 — WhatsApp oficial.
    'whatsapp.config': { text: 'cambió dónde caen los mensajes de WhatsApp de' },
    'whatsapp.columns': { text: 'cambió las columnas de WhatsApp de la lista' },
    'whatsapp.subscribe': { text: 'suscribió a los avisos de Meta la cuenta de WhatsApp' },
    // v0.1.449 (ADR-S108) — modo agencia.
    'agency.client_create': { text: 'creó la empresa cliente' },
    'agency.client_rename': { text: 'cambió el nombre de la empresa cliente' },
    'agency.client_pause': { text: 'pausó (solo lectura) la empresa cliente', danger: true },
    'agency.client_resume': { text: 'reactivó la empresa cliente' },
    'agency.enter': { text: 'entró por primera vez como parte de la agencia a' },
    'agency.access': { text: 'entró como parte de la agencia a' },
    'agency.support': { text: 'cambió el contacto de soporte que ven sus empresas cliente' },
    'agency.link': { text: 'quedó como empresa cliente de una agencia:' },
    'agency.unlink': { text: 'dejó de ser empresa cliente de la agencia', danger: true },
    'agency.settings': { text: 'cambió los ajustes de la agencia' },
    'agency.billing': { text: 'cambió los planes y las reglas de cobro de la agencia' },
    'agency.client_billing': { text: 'cambió el plan o el «pagado hasta» de la empresa cliente' },
    'agency.payment': { text: 'registró un pago de la empresa cliente' },
    'agency.payment_undo': { text: 'deshizo un pago de la empresa cliente', danger: true },
    'agency.charge_create': { text: 'creó un link de pago para la empresa cliente' },
    'agency.charge_cancel': { text: 'anuló un link de pago de la empresa cliente' },
    'agency.clients_list': { text: 'creó la lista «Empresas cliente»' },
    'agency.debit_start': { text: 'pidió activar el débito automático de la empresa cliente' },
    'agency.debit_cancel': { text: 'canceló el débito automático de la empresa cliente', danger: true },
    // v0.1.442 — webhooks de eventos.
    'webhook.create': { text: 'creó el webhook' },
    'webhook.update': { text: 'cambió el webhook' },
    'webhook.delete': { text: 'borró el webhook', danger: true },
    'webhook.rotate_secret': { text: 'creó un secreto nuevo para el webhook' },
};

function describe(entry: AuditEntry): { text: string; danger: boolean } {
    const meta = ACTION_META[entry.action];
    return { text: meta?.text ?? entry.action, danger: meta?.danger ?? false };
}

/** Detalle corto del `meta` cuando aporta (rol nuevo, tipos, dominios…). */
function metaHint(entry: AuditEntry): string {
    const m = entry.meta ?? {};
    if (typeof m.role === 'string') return `${__('rol')}: ${m.role}`;
    if (typeof m.from === 'string' && typeof m.to === 'string') return `${m.from} → ${m.to}`;
    if (Array.isArray(m.roles) && m.roles.length > 0) return `${__('roles')}: ${m.roles.join(', ')}`;
    if (Array.isArray(m.domains) && m.domains.length > 0) return String(m.domains.join(', '));
    if (typeof m.host === 'string') return m.host;
    return '';
}

export function AuditLogPanel(): JSX.Element | null {
    const tenantId = useSession((s) => s.activeTenantId);
    const isAdmin = activeMembership()?.role === 'admin';
    const query = useQuery({
        queryKey: ['workspace-audit', tenantId],
        queryFn: async () => (await api.getAuditLog(50)).data,
        enabled: isAdmin,
        staleTime: 30_000,
        retry: false,
    });

    // Se auto-oculta si el backend responde 403 (no admin) — mismo patrón que
    // el resto de los paneles gateados.
    if (!isAdmin || query.isError) return null;

    const entries = query.data ?? [];

    return (
        <section className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div>
                <h2 className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-base imcrm-font-semibold">
                    <History className="imcrm-h-4 imcrm-w-4 imcrm-text-muted-foreground" />
                    {__('Registro de actividad')}
                </h2>
                <p className="imcrm-mt-1 imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Quién cambió la configuración de la empresa o borró datos. Los cambios de registros se ven en la actividad de cada ficha.')}
                </p>
            </div>

            {query.isLoading ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Cargando…')}</p>
            ) : entries.length === 0 ? (
                <div className="imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-border imcrm-p-6 imcrm-text-center imcrm-text-sm imcrm-text-muted-foreground">
                    {__('Todavía no hay acciones registradas.')}
                </div>
            ) : (
                <ul className="imcrm-flex imcrm-flex-col imcrm-divide-y imcrm-divide-border imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card">
                    {entries.map((entry) => {
                        const { text, danger } = describe(entry);
                        const hint = metaHint(entry);
                        return (
                            <li key={entry.id} className="imcrm-flex imcrm-items-start imcrm-gap-3 imcrm-px-4 imcrm-py-2.5">
                                {danger && (
                                    <ShieldAlert className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-destructive" />
                                )}
                                <div className="imcrm-min-w-0 imcrm-flex-1">
                                    <p className="imcrm-text-sm imcrm-text-foreground">
                                        <strong className="imcrm-font-medium">
                                            {entry.user_name ?? __('Sistema')}
                                        </strong>{' '}
                                        {__(text)}{' '}
                                        {entry.target_label !== '' && (
                                            <span className="imcrm-font-medium">«{entry.target_label}»</span>
                                        )}
                                    </p>
                                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                        {formatDateTimeStr(entry.created_at)}
                                        {hint !== '' ? ` · ${hint}` : ''}
                                    </p>
                                </div>
                                {danger && (
                                    <Badge variant="secondary" className="imcrm-shrink-0 imcrm-text-[10px]">
                                        {__('destructiva')}
                                    </Badge>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
