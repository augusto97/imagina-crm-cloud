import { useState } from 'react';
import { EyeOff, Loader2, MailPlus } from 'lucide-react';
import { GUEST_LEVELS, GUEST_LEVEL_LABELS, type GuestInviteResult, type GuestLevel } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { __, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Qué deja hacer cada nivel, en una línea. */
export const GUEST_LEVEL_HINTS: Record<GuestLevel, string> = {
    view: 'Mira, sin cambiar nada.',
    comment: 'Mira y deja comentarios.',
    edit: 'Mira, comenta y cambia los datos (nunca borra).',
};

export function GuestLevelSelect({
    value,
    onChange,
    label,
    className,
    disabled,
}: {
    value: GuestLevel;
    onChange: (l: GuestLevel) => void;
    label: string;
    className?: string;
    disabled?: boolean;
}): JSX.Element {
    return (
        <Select
            value={value}
            onChange={(e) => onChange(e.target.value as GuestLevel)}
            aria-label={label}
            className={className ?? 'imcrm-h-9 imcrm-w-[150px]'}
            disabled={disabled}
            title={__(GUEST_LEVEL_HINTS[value])}
            data-testid="guest-level"
        >
            {GUEST_LEVELS.map((l) => (
                <option key={l} value={l}>
                    {__(GUEST_LEVEL_LABELS[l])}
                </option>
            ))}
        </Select>
    );
}

/**
 * v0.1.525 — Qué va a ver la persona de afuera, dicho ANTES de invitarla: ni
 * lo que el equipo conversa entre sí ni lo que quien comparte no ve.
 */
export function GuestSeesNote({ wholeList = false, className }: { wholeList?: boolean; className?: string }): JSX.Element {
    return (
        <p className={cn('imcrm-flex imcrm-items-start imcrm-gap-1.5 imcrm-text-xs imcrm-leading-relaxed imcrm-text-muted-foreground', className)} data-testid="guest-sees-note">
            <EyeOff className="imcrm-mt-0.5 imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0" aria-hidden />
            {wholeList
                ? __('Las personas de afuera no ven los comentarios internos del equipo ni los campos que tú no ves.')
                : __('No verá los comentarios internos del equipo ni los campos que tú no ves. Sí verá lo que comente y lo que le respondan.')}
        </p>
    );
}

/**
 * v0.1.525 — Un acceso que hoy vale menos de lo que dice: nunca da más que lo
 * que puede quien lo compartió. `null` si vale lo que dice.
 */
export function reducedShareNote(level: GuestLevel, effective: GuestLevel | null): string | null {
    if (effective === level) return null;
    if (effective === null) return __('Sin acceso por ahora: quien lo compartió ya no ve este registro. Vuelve a compartirlo o quita a la persona.');
    return sprintf(
        /* translators: %s: access level ("Puede ver") */
        __('Por ahora vale como «%s»: quien lo compartió ya no puede cambiar este registro.'),
        __(GUEST_LEVEL_LABELS[effective]),
    );
}

export function ShareReduced({ level, effective }: { level: GuestLevel; effective: GuestLevel | null }): JSX.Element | null {
    const note = reducedShareNote(level, effective);
    return note ? (
        <span className="imcrm-block imcrm-whitespace-normal imcrm-text-xs imcrm-leading-snug imcrm-text-warning" data-testid="share-reduced">
            {note}
        </span>
    ) : null;
}

/** Texto tras invitar: cuenta nueva (correo de invitación) o existente (aviso). */
export function guestInvitedNotice(email: string, r: GuestInviteResult): string {
    if (r.invited) return sprintf(__('Le mandamos a %s una invitación para entrar.'), email);
    return r.notified
        ? sprintf(__('%s ya tenía cuenta: le avisamos por correo.'), email)
        : sprintf(__('%s ya tenía cuenta: ya puede entrar (el aviso por correo no salió).'), email);
}

/**
 * C3 — Formulario para invitar a alguien de AFUERA por email con un nivel.
 * Lo usan «Compartir» de la lista y «Compartir este registro».
 */
export function GuestInviteForm({
    onInvite,
    idPrefix,
    busy,
}: {
    onInvite: (input: { email: string; level: GuestLevel }) => Promise<void>;
    idPrefix: string;
    busy?: boolean;
}): JSX.Element {
    const [email, setEmail] = useState('');
    const [level, setLevel] = useState<GuestLevel>('view');
    const [error, setError] = useState<string | null>(null);
    const submit = async (e: React.FormEvent): Promise<void> => {
        e.preventDefault();
        if (!email.trim()) return;
        setError(null);
        try {
            await onInvite({ email: email.trim(), level });
            setEmail('');
        } catch (err) {
            setError(err instanceof Error ? err.message : __('No se pudo compartir.'));
        }
    };
    return (
        <form onSubmit={(e) => void submit(e)} className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-testid="guest-invite-form">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <Input
                    id={`${idPrefix}-guest-email`}
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={__('correo@deafuera.com')}
                    aria-label={__('Correo de la persona invitada')}
                    className="imcrm-h-9 imcrm-min-w-[180px] imcrm-flex-1"
                />
                <GuestLevelSelect value={level} onChange={setLevel} label={__('Nivel de acceso de la persona invitada')} />
                <Button type="submit" size="sm" className="imcrm-h-9 imcrm-gap-1.5" disabled={!email.trim() || busy}>
                    {busy ? <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> : <MailPlus className="imcrm-h-4 imcrm-w-4" />}
                    {__('Invitar')}
                </Button>
            </div>
            {error && <p className="imcrm-text-xs imcrm-text-destructive">{error}</p>}
            <GuestSeesNote />
        </form>
    );
}
