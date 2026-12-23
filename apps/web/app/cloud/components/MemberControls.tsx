import { useState } from 'react';
import { Loader2, MailPlus, RotateCw, UserPlus, X } from 'lucide-react';
import type { AddMemberResult, StaffRole } from '@imagina-base/shared';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { __ } from '@/lib/i18n';

/**
 * v0.1.240 — Piezas compartidas para gestionar el EQUIPO de una empresa: las
 * usan el panel de Miembros (admin de la empresa) y el detalle de empresa de la
 * consola de plataforma, así las dos superficies se comportan igual. Son
 * presentacionales: cada pantalla trae su propia capa de datos.
 */

export const STAFF_ROLES: StaffRole[] = ['admin', 'manager', 'agent', 'viewer'];
export const ROLE_LABELS: Record<string, string> = {
    admin: 'Admin',
    manager: 'Manager',
    agent: 'Agente',
    viewer: 'Lector',
    client: 'Cliente (portal)',
    guest: 'Invitado',
};

/** C2 — un rol propio para el selector (su base decide el acceso por defecto). */
export interface CustomRoleOption {
    id: number;
    name: string;
    base_role: string;
}

const ROLE_HINTS: Record<StaffRole, string> = {
    admin: 'Todo, incluidos miembros, plan y ajustes de la empresa',
    manager: 'Trabaja con todos los registros y arma vistas y tableros',
    agent: 'Trabaja con los registros según los permisos de cada lista',
    viewer: 'Sólo mira',
};

export function errorMessage(err: unknown, fallback = 'Error'): string {
    return err instanceof Error && err.message ? err.message : fallback;
}

/** Texto de confirmación tras sumar a alguien. */
export function addedNotice(r: AddMemberResult): string {
    if (r.invited) return `${__('Invitación enviada a')} ${r.email}. ${__('Va a aparecer como pendiente hasta que defina su contraseña.')}`;
    if (r.pending) return `${r.email} ${__('ya estaba invitado: le mandamos un enlace nuevo.')}`;
    return r.notified
        ? `${r.name} ${__('ya tenía cuenta: lo sumamos y le avisamos por correo.')}`
        : `${r.name} ${__('ya tenía cuenta: lo sumamos (el aviso por correo no salió).')}`;
}

export function RoleSelect({
    value,
    onChange,
    disabled,
    label,
    compact = false,
    customRoles = [],
    customRoleId = null,
}: {
    value: StaffRole;
    /** C2 — con un rol propio elegido, `customRoleId` es su id y `role` su base. */
    onChange: (r: StaffRole, customRoleId: number | null) => void;
    disabled?: boolean;
    label: string;
    compact?: boolean;
    customRoles?: CustomRoleOption[];
    customRoleId?: number | null;
}): JSX.Element {
    const current = customRoleId ? customRoles.find((r) => r.id === customRoleId) : undefined;
    return (
        <select
            aria-label={label}
            value={current ? `custom:${current.id}` : value}
            onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('custom:')) {
                    const picked = customRoles.find((r) => `custom:${r.id}` === v);
                    if (picked) onChange(picked.base_role as StaffRole, picked.id);
                    return;
                }
                onChange(v as StaffRole, null);
            }}
            disabled={disabled}
            title={current ? `${__('Rol propio basado en')} ${ROLE_LABELS[current.base_role] ?? current.base_role}` : ROLE_HINTS[value]}
            data-testid="member-role-select"
            className={
                compact
                    ? 'imcrm-h-8 imcrm-max-w-[11rem] imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-background imcrm-pl-2 imcrm-pr-7 imcrm-text-sm max-sm:imcrm-h-10'
                    : 'imcrm-h-9 imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-background imcrm-pl-2 imcrm-pr-7 imcrm-text-sm max-sm:imcrm-h-10'
            }
        >
            {customRoles.length > 0 ? (
                <>
                    <optgroup label={__('Roles fijos')}>
                        {STAFF_ROLES.map((r) => (
                            <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                            </option>
                        ))}
                    </optgroup>
                    <optgroup label={__('Roles propios')}>
                        {customRoles.map((r) => (
                            <option key={r.id} value={`custom:${r.id}`}>
                                {r.name}
                            </option>
                        ))}
                    </optgroup>
                </>
            ) : (
                STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                    </option>
                ))
            )}
        </select>
    );
}

/**
 * Alta por email. Si la persona no tiene cuenta, se crea por invitación y le
 * llega un correo para definir su contraseña; el nombre es opcional.
 */
export function MemberInviteForm({
    onSubmit,
    idPrefix,
    stacked = false,
    customRoles = [],
}: {
    onSubmit: (input: { email: string; name?: string; role: StaffRole; custom_role_id?: number | null }) => Promise<AddMemberResult>;
    idPrefix: string;
    /** Siempre en columna (paneles angostos, como el detalle de la consola). */
    stacked?: boolean;
    /** C2 — los roles propios de la empresa, para invitar directo con uno. */
    customRoles?: CustomRoleOption[];
}): JSX.Element {
    const [email, setEmail] = useState('');
    const [name, setName] = useState('');
    const [role, setRole] = useState<StaffRole>('agent');
    const [customRoleId, setCustomRoleId] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const submit = async (e: React.FormEvent): Promise<void> => {
        e.preventDefault();
        if (!email.trim()) return;
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const r = await onSubmit({
                email: email.trim(),
                name: name.trim() || undefined,
                role,
                ...(customRoleId ? { custom_role_id: customRoleId } : {}),
            });
            setEmail('');
            setName('');
            setNotice(addedNotice(r));
        } catch (err) {
            setError(errorMessage(err, __('No se pudo agregar')));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="imcrm-space-y-2">
            <form
                onSubmit={(e) => void submit(e)}
                className={
                    stacked
                        ? 'imcrm-grid imcrm-grid-cols-[minmax(0,1fr)_auto_auto] imcrm-items-end imcrm-gap-2 [&>div]:imcrm-col-span-3'
                        : 'imcrm-grid imcrm-grid-cols-1 imcrm-gap-2 sm:imcrm-grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto] sm:imcrm-items-end'
                }
                data-testid="member-invite-form"
            >
                <div className="imcrm-space-y-1">
                    <label htmlFor={`${idPrefix}-email`} className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Email')}
                    </label>
                    <Input
                        id={`${idPrefix}-email`}
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="colega@empresa.com"
                    />
                </div>
                <div className="imcrm-space-y-1">
                    <label htmlFor={`${idPrefix}-name`} className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Nombre (si no tiene cuenta)')}
                    </label>
                    <Input
                        id={`${idPrefix}-name`}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={__('Opcional')}
                    />
                </div>
                <RoleSelect
                    value={role}
                    customRoles={customRoles}
                    customRoleId={customRoleId}
                    onChange={(r, c) => {
                        setRole(r);
                        setCustomRoleId(c);
                    }}
                    label={__('Rol')}
                />
                <Button type="submit" size="sm" className="imcrm-h-9 imcrm-gap-1.5" disabled={!email.trim() || busy}>
                    {busy ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <UserPlus className="imcrm-h-4 imcrm-w-4" />}
                    {__('Invitar')}
                </Button>
            </form>
            {error && (
                <p role="alert" className="imcrm-text-sm imcrm-text-destructive">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-text-sm imcrm-text-success">
                    <MailPlus className="imcrm-mt-0.5 imcrm-h-4 imcrm-w-4 imcrm-shrink-0" aria-hidden />
                    {notice}
                </p>
            )}
        </div>
    );
}

export interface MemberRowData {
    user_id: number;
    name: string;
    email: string;
    role: string;
    pending?: boolean;
    disabled?: boolean;
    /** C2 — su rol propio (si tiene uno). */
    custom_role_id?: number | null;
    custom_role_name?: string | null;
    /** v0.1.449 (ADR-S108) — entra como parte de la agencia de la empresa. */
    via_agency?: boolean;
}

/**
 * Una persona del equipo: rol editable, "Invitación pendiente" + Reenviar, y
 * quitar con confirmación. Los clientes del portal se muestran sin controles
 * (su acceso vive en la ficha del registro).
 */
export function MemberRow({
    member,
    isSelf = false,
    onRole,
    onResend,
    onRemove,
    extra,
    customRoles = [],
}: {
    member: MemberRowData;
    isSelf?: boolean;
    onRole: (role: StaffRole, customRoleId: number | null) => Promise<unknown>;
    onResend: () => Promise<unknown>;
    onRemove: () => Promise<unknown>;
    /** Acciones extra al final de la fila (p. ej. "Impersonar" en la consola). */
    extra?: React.ReactNode;
    /** C2 — los roles propios de la empresa (el selector los ofrece). */
    customRoles?: CustomRoleOption[];
}): JSX.Element {
    const confirm = useConfirm();
    const [busy, setBusy] = useState<null | 'role' | 'resend' | 'remove'>(null);
    const [error, setError] = useState<string | null>(null);
    const [resent, setResent] = useState(false);
    // v0.1.449 — a quien entra por la agencia lo maneja la agencia: sin acciones acá.
    const viaAgency = member.via_agency === true;
    const staff = member.role !== 'client' && member.role !== 'guest' && !viaAgency;

    const run = async (kind: 'role' | 'resend' | 'remove', fn: () => Promise<unknown>): Promise<boolean> => {
        setBusy(kind);
        setError(null);
        try {
            await fn();
            return true;
        } catch (err) {
            setError(errorMessage(err));
            return false;
        } finally {
            setBusy(null);
        }
    };

    const remove = async (): Promise<void> => {
        const ok = await confirm({
            title: `${__('¿Quitar a')} ${member.name}?`,
            description: __('Deja de entrar a esta empresa al instante, y se borran los accesos que tenía sólo para sí en alguna lista. Su cuenta y lo que escribió quedan; puedes volver a sumarla cuando quieras.'),
            confirmLabel: __('Quitar'),
            destructive: true,
        });
        if (ok) await run('remove', onRemove);
    };

    return (
        <li
            data-testid="member-row"
            data-email={member.email}
            className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-2 imcrm-rounded-lg imcrm-px-2 imcrm-py-2 imcrm-transition-colors hover:imcrm-bg-muted/40"
        >
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-basis-48 imcrm-items-center imcrm-gap-2.5">
                <Avatar name={member.name} />
                <div className="imcrm-min-w-0">
                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-1.5 imcrm-text-sm imcrm-font-medium">
                        <span className="imcrm-truncate">{member.name}</span>
                        {isSelf && <span className="imcrm-text-xs imcrm-font-normal imcrm-text-muted-foreground">({__('tú')})</span>}
                        {member.pending && (
                            <Badge variant="warning" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]" data-testid="member-pending">
                                {__('Invitación pendiente')}
                            </Badge>
                        )}
                        {viaAgency && (
                            <Badge variant="info" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]" data-testid="member-via-agency">
                                {__('Equipo de la agencia')}
                            </Badge>
                        )}
                        {member.disabled && (
                            <Badge variant="destructive" className="imcrm-px-1.5 imcrm-py-0 imcrm-text-[10px]">
                                {__('Desactivada')}
                            </Badge>
                        )}
                    </div>
                    <div className="imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">{member.email}</div>
                    {error && (
                        <div role="alert" className="imcrm-text-xs imcrm-text-destructive">
                            {error}
                        </div>
                    )}
                </div>
            </div>
            <div className="imcrm-ml-auto imcrm-flex imcrm-shrink-0 imcrm-items-center imcrm-gap-1.5">
                {member.pending && staff && (
                    <Button
                        variant="ghost"
                        size="sm"
                        className="imcrm-h-8 imcrm-gap-1 imcrm-px-2 imcrm-text-xs"
                        disabled={busy !== null || resent}
                        onClick={() => void run('resend', onResend).then((ok) => ok && setResent(true))}
                        title={__('Manda un enlace nuevo para definir la contraseña (vence en 7 días)')}
                    >
                        {busy === 'resend' ? <Loader2 className="imcrm-h-3.5 imcrm-w-3.5 imcrm-animate-spin" /> : <RotateCw className="imcrm-h-3.5 imcrm-w-3.5" />}
                        {resent ? __('Reenviada') : __('Reenviar')}
                    </Button>
                )}
                {staff ? (
                    <RoleSelect
                        compact
                        value={member.role as StaffRole}
                        customRoles={customRoles}
                        customRoleId={member.custom_role_id ?? null}
                        onChange={(r, c) => void run('role', () => onRole(r, c))}
                        disabled={busy !== null}
                        label={`${__('Rol de')} ${member.name}`}
                    />
                ) : viaAgency ? (
                    <span
                        className="imcrm-text-xs imcrm-text-muted-foreground"
                        title={__('Entra como administrador por la agencia. Cada vez que entra queda en el registro de actividad; su acceso lo maneja la agencia.')}
                    >
                        {__('Admin · por la agencia')}
                    </span>
                ) : (
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">{ROLE_LABELS[member.role] ?? member.role}</span>
                )}
                {extra}
                {!isSelf && staff && (
                    <button
                        type="button"
                        onClick={() => void remove()}
                        disabled={busy !== null}
                        aria-label={`${__('Quitar a')} ${member.name}`}
                        title={__('Quitar de la empresa')}
                        className="imcrm-inline-flex imcrm-h-8 imcrm-w-8 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-muted-foreground hover:imcrm-bg-destructive/10 hover:imcrm-text-destructive disabled:imcrm-opacity-50 max-sm:imcrm-h-10 max-sm:imcrm-w-10"
                    >
                        {busy === 'remove' ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <X className="imcrm-h-4 imcrm-w-4" />}
                    </button>
                )}
            </div>
        </li>
    );
}
