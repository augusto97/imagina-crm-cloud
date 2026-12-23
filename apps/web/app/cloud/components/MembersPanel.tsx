import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanEye, Search, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { accessReviewHref } from '@/admin/access-review/accessView';
import { api, useSession } from '@/cloud/session';
import { LoadError } from '@/components/LoadError';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCustomRoles } from '@/hooks/useCustomRoles';
import { __, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { MemberInviteForm, MemberRow, ROLE_LABELS } from './MemberControls';

/** Con pocas personas, buscar estorba. */
const SEARCH_FROM = 8;

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Panel admin de miembros del workspace. Sólo se monta para el rol `admin`
 * (el backend igualmente lo exige, regla de oro: el front sólo oculta).
 *
 * v0.1.240: se INVITA por email — si la persona no tiene cuenta, se le crea y
 * le llega un correo para definir su contraseña (antes había que pedirle que
 * se registrara primero, y el registro le armaba una empresa propia vacía).
 * Las invitaciones sin abrir se ven como pendientes, con Reenviar. Guard rails
 * server-side: último admin, auto-baja, límite de usuarios del plan.
 */
export function MembersPanel(): JSX.Element {
    const qc = useQueryClient();
    const tenantId = useSession((s) => s.activeTenantId);
    const meId = useSession((s) => s.user?.id ?? null);
    const invalidate = (): Promise<void> => qc.invalidateQueries({ queryKey: ['members', tenantId] });

    const membersQ = useQuery({
        queryKey: ['members', tenantId],
        queryFn: () => api.listMembers(),
    });
    const pending = membersQ.data?.filter((m) => m.pending).length ?? 0;
    // v0.1.449 (ADR-S108) — el equipo de la agencia va al final y aparte en la cuenta.
    const viaAgency = membersQ.data?.filter((m) => m.via_agency).length ?? 0;
    const sorted = membersQ.data ? [...membersQ.data.filter((m) => !m.via_agency), ...membersQ.data.filter((m) => m.via_agency)] : undefined;
    const [q, setQ] = useState('');
    const needle = fold(q.trim());
    const shown = sorted?.filter((m) => needle === '' || fold(`${m.name} ${m.email} ${m.custom_role_name ?? ROLE_LABELS[m.role] ?? ''}`).includes(needle));
    // C2 — el selector de rol ofrece también los roles propios.
    const customRoles = useCustomRoles().data?.custom ?? [];

    return (
        <Card>
            <CardHeader>
                <div className="imcrm-flex imcrm-items-start imcrm-gap-3">
                    <span className="imcrm-flex imcrm-h-9 imcrm-w-9 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-bg-muted/70 imcrm-text-foreground/60 imcrm-ring-1 imcrm-ring-border">
                        <Users className="imcrm-h-4 imcrm-w-4" aria-hidden />
                    </span>
                    <div>
                        <CardTitle>Miembros de la empresa</CardTitle>
                        <CardDescription>
                            Invita a tu equipo por email y elige su rol. Si la persona no tiene cuenta, le llega un correo
                            para definir su contraseña; si ya tiene, queda sumada al instante. Los clientes del portal se
                            manejan desde la ficha de cada registro.
                        </CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="imcrm-space-y-4 imcrm-pt-0">
                <div data-tour="members-invite">
                    <MemberInviteForm
                        idPrefix="member"
                        customRoles={customRoles}
                        onSubmit={async (input) => {
                            const r = await api.addMember(input);
                            await invalidate();
                            return r;
                        }}
                    />
                </div>

                <div className="imcrm-border-t imcrm-border-border imcrm-pt-3" data-tour="members-list">
                    {loadFailed(membersQ) && <LoadError query={membersQ} title={__('No se pudo cargar tu equipo')} variant="bare" />}
                    {membersQ.isLoading && <div className="imcrm-h-32 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />}
                    {(sorted?.length ?? 0) > SEARCH_FROM && (
                        <div className="imcrm-relative imcrm-mb-2">
                            <Search className="imcrm-pointer-events-none imcrm-absolute imcrm-left-2.5 imcrm-top-1/2 imcrm-h-4 imcrm-w-4 -imcrm-translate-y-1/2 imcrm-text-muted-foreground" aria-hidden />
                            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={__('Buscar por nombre, correo o rol')} aria-label={__('Buscar en tu equipo')} className="imcrm-pl-8" />
                        </div>
                    )}
                    <p className="imcrm-mb-1 imcrm-text-xs imcrm-text-muted-foreground">
                        {membersQ.data
                            ? `${membersQ.data.length - viaAgency} ${membersQ.data.length - viaAgency === 1 ? 'persona' : 'personas'}${pending > 0 ? ` · ${pending} con invitación pendiente` : ''}${viaAgency > 0 ? ` · ${viaAgency} de la agencia` : ''}`
                            : null}
                    </p>
                    <ul className="imcrm-space-y-1">
                        {shown?.map((m) => (
                            <MemberRow
                                key={m.user_id}
                                member={m}
                                isSelf={m.user_id === meId}
                                customRoles={customRoles}
                                extra={
                                    m.role !== 'client' && m.role !== 'guest' ? (
                                        <Button asChild variant="ghost" size="icon" className="imcrm-h-8 imcrm-w-8 imcrm-text-muted-foreground max-sm:imcrm-h-10 max-sm:imcrm-w-10">
                                            <Link to={accessReviewHref({ subject: { kind: 'person', id: String(m.user_id) } })} aria-label={sprintf(__('Ver qué puede ver y hacer %s'), m.name)} title={__('Ver sus accesos')} data-testid="member-access">
                                                <ScanEye className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            </Link>
                                        </Button>
                                    ) : undefined
                                }
                                onRole={async (role, customRoleId) => {
                                    await api.updateMemberRole(m.user_id, { role, custom_role_id: customRoleId });
                                    await invalidate();
                                }}
                                onResend={() => api.resendMemberInvite(m.user_id)}
                                onRemove={async () => {
                                    await api.removeMember(m.user_id);
                                    await invalidate();
                                }}
                            />
                        ))}
                    </ul>
                    {shown?.length === 0 && <p className="imcrm-py-3 imcrm-text-sm imcrm-text-muted-foreground">{__('Nadie coincide con esa búsqueda.')}</p>}
                </div>
            </CardContent>
        </Card>
    );
}
