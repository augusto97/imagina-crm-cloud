import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional, type OnModuleInit } from '@nestjs/common';
import { incrWithTtl } from '../redis/redis.util';
import {
    FALLBACK_TIME_ZONE,
    addDaysYmd,
    automationCommentAuthor,
    dueBucket,
    finishedStatusValues,
    jsonbKeyForField,
    pickDueField,
    pickStatusField,
    readListFeatures,
    readNotificationPrefs,
    resolveTitleFieldId,
    teamIdsOf,
    updateNotificationPrefsSchema,
    zonedNowNaive,
    zonedToday,
    type CreateReminderInput,
    type Field,
    type FollowStateDto,
    type List,
    type ListNotificationsQuery,
    type MarkNotificationsInput,
    type MyWorkChecklistItem,
    type MyWorkComment,
    type MyWorkDto,
    type MyWorkItem,
    type NotificationDto,
    type NotificationKind,
    type NotificationPrefs,
    type NotificationsPage,
    type ReminderDto,
    type Role,
    type UpdateNotificationPrefsInput,
    type UpdateReminderInput,
    type UpgradeRequestInput,
    type UpgradeRequestResult,
    PLAN_LIMIT_LABELS,
    planModuleLabel,
} from '@imagina-base/shared';
import { and, asc, desc, eq, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { memberNames } from '../tenancy/member-names';
import type Redis from 'ioredis';
import { ENV, type Env } from '../config/env';
import { DRIZZLE, type Db } from '../db/client';
import {
    comments,
    lists,
    memberships,
    notifications,
    recordChecklistItems,
    recordChecklists,
    records,
    recordFollows,
    reminders,
    tenants,
    users,
} from '../db/schema';
import { DomainsService } from '../domains/domains.service';
import { FieldsService } from '../fields/fields.service';
import { ListsService } from '../lists/lists.service';
import { MailService } from '../mail/mail.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RecordChangeHub, type RecordChange } from '../records/record-change-hub';
import { assignmentKeys, type AclSubject, type GuestShare, effectivePermissions, guestExtraHidden, scopeWhere, withDependentComputed } from '../lists/list-acl';
import { commentsVisibleTo } from '../comments/comment-visibility';
import { loadGuestShares } from '../guests/guest-shares';
import { compileFilterTree, type FilterableField } from '../records/query-builder';
import { RecordsService } from '../records/records.service';
import { REDIS } from '../redis/redis.module';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import {
    changeSummary,
    checklistAssignedBody,
    checklistAssignedTitle,
    commentAssignedTitle,
    digestEmail,
    newlyAssigned,
    newlyAssignedTeams,
    notificationEmail,
    notificationTitle,
    teamAssignedTitle,
    teamMentionTitle,
    type DigestItem,
} from './notification-text';
import { TeamsService } from '../teams/teams.service';
import { NotifyHub, type NotifyEvent } from './notify-hub';
import { PushService } from '../pwa/push.service';

/** Avisos por correo en el momento: tope por persona y hora (una edición masiva no inunda la casilla). */
const MAIL_PER_HOUR = 10;
/** Un «cambió» sin leer del mismo registro se ACTUALIZA en vez de sumar otro, dentro de esta ventana. */
const COALESCE_MS = 30 * 60 * 1000;
/** Destinatarios por evento (un registro con cientos de seguidores es un caso raro; se corta). */
const MAX_RECIPIENTS = 100;
/** «Mi trabajo»: listas que se recorren y registros por grupo. */
const MAX_WORK_LISTS = 200;
const MAX_ITEMS = 200;
/** v0.1.393 — recordatorios por tanda y tandas por minuto (el resto, al siguiente). */
const REMINDER_BATCH = 200;
const REMINDER_MAX_ROUNDS = 10;

const NO_HIDDEN: ReadonlySet<number> = new Set<number>();

interface RecordCtx {
    list: List;
    fields: Field[];
    title: string;
    data: Record<string, unknown>;
}

interface Recipient {
    userId: number;
    role: Role;
    email: string;
    prefs: NotificationPrefs;
    /** C1 — sus equipos: el ACL del registro también se mira por equipo. */
    teamIds: number[];
    /** C2 — su rol propio: la fila de ese rol en el acceso de la lista cuenta. */
    customRoleId: number | null;
}

/**
 * v0.1.276 (ADR-S40) — «Mi trabajo» + bandeja de avisos.
 *
 * Escucha lo que pasa (comentarios y menciones por `NotifyHub`, cambios de
 * campos por `RecordChangeHub`) y escribe un aviso por destinatario. Cada
 * destinatario se filtra con el MISMO ACL del registro: nadie se entera de un
 * registro que no puede ver. Nunca se le avisa a alguien de lo que hizo él.
 */
/** v0.1.433 — Horas que se espera a un resumen que no salió a su hora. */
export const DIGEST_CATCHUP_HOURS = 6;

/**
 * ¿Le toca el resumen a esta hora local? A la hora elegida o, si esa vuelta no
 * corrió (caída, reinicio), en las siguientes del MISMO día. Lo que ya salió
 * hoy lo frena la marca de Redis por día.
 */
export function digestHourDue(localHour: number, chosenHour: number): boolean {
    return localHour >= chosenHour && localHour < chosenHour + DIGEST_CATCHUP_HOURS;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
    private readonly logger = new Logger(NotificationsService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        private readonly tenantDb: TenantDb,
        private readonly lists: ListsService,
        private readonly fields: FieldsService,
        private readonly records: RecordsService,
        private readonly realtime: RealtimeService,
        private readonly mail: MailService,
        @Inject(REDIS) private readonly redis: Redis,
        @Inject(ENV) private readonly env: Env,
        @Optional() private readonly hub?: NotifyHub,
        @Optional() private readonly changes?: RecordChangeHub,
        @Optional() private readonly timeZones?: TenantTimeZones,
        @Optional() private readonly domains?: DomainsService,
        @Optional() private readonly teams?: TeamsService,
        /** H1 — el canal push (a los dispositivos donde la persona lo activó). */
        @Optional() private readonly push?: PushService,
    ) {}

    onModuleInit(): void {
        this.hub?.subscribe((e) => this.onNotify(e));
        this.changes?.subscribe((c) => this.onRecordChange(c));
    }

    // ─────────────────────────── Eventos ───────────────────────────

    async onNotify(e: NotifyEvent): Promise<void> {
        if (e.type === 'booking') {
            // D5 — quien atiende sigue su cita (le llegan los cambios del equipo).
            if (e.kind === 'assigned') await this.follow(e.tenantId, e.listId, e.recordId, e.userIds);
            await this.deliver(e.tenantId, e.kind, e.userIds, { listId: e.listId, recordId: e.recordId, actorId: null, title: e.title, body: e.body, excludeGuests: true });
            return;
        }
        if (e.type === 'shop') {
            // v0.1.412 — a quienes eligió la tienda; quedan siguiendo el pedido.
            await this.follow(e.tenantId, e.listId, e.recordId, e.userIds);
            await this.deliver(e.tenantId, 'shop', e.userIds, { listId: e.listId, recordId: e.recordId, actorId: null, title: e.title, body: e.body, excludeGuests: true });
            return;
        }
        if (e.type === 'signature') {
            // D6 — a quien pidió la firma (con el ACL de siempre en `deliver`).
            await this.deliver(e.tenantId, 'signature', e.userIds, { listId: e.listId, recordId: e.recordId, actorId: null, title: e.title, body: e.body, excludeGuests: true });
            return;
        }
        if (e.type === 'form') {
            // v0.1.525 — el título del registro va como lo ve cada persona.
            const ctx = await this.recordCtx(e.tenantId, e.listId, e.recordId);
            if (!ctx) return;
            await this.deliver(e.tenantId, 'form', e.userIds, {
                listId: e.listId,
                recordId: e.recordId,
                actorId: null,
                ctx,
                title: (record) => `Respuesta nueva en «${e.formName}»: ${record}`.slice(0, 280),
                body: '',
                excludeGuests: true,
            });
            return;
        }
        if (e.type === 'timesheet') {
            // v0.1.508 (I11) — una hoja de horas: a quienes aprueban o a su dueño.
            await this.deliver(e.tenantId, 'approval', e.userIds, { listId: null, recordId: null, actorId: e.actorId > 0 ? e.actorId : null, title: e.title, body: e.body });
            return;
        }
        if (e.type === 'subscription') {
            // v0.1.367 — quien creó la suscripción y quienes siguen el registro.
            const followers = await this.followerIds(e.tenantId, e.recordId);
            await this.deliver(e.tenantId, 'subscription', [...e.userIds, ...followers], {
                listId: e.listId,
                recordId: e.recordId,
                actorId: null,
                title: e.title,
                body: e.body,
                excludeGuests: true,
            });
            return;
        }
        if (e.type === 'portal_record_created') {
            // Lo que el cliente abre desde su portal le llega a quien sigue SU
            // registro (no hay seguidores en uno recién creado).
            const followers = await this.followerIds(e.tenantId, e.parentRecordId);
            await this.follow(e.tenantId, e.listId, e.recordId, followers);
            // v0.1.525 — el título, tal como lo ve cada persona (con `ctx`).
            const created = await this.recordCtx(e.tenantId, e.listId, e.recordId);
            if (!created) return;
            await this.deliver(e.tenantId, 'update', followers, {
                listId: e.listId,
                recordId: e.recordId,
                actorId: e.actorId,
                title: (recordTitle: string) => `${clientLabel(e.clientName)} creó «${recordTitle.slice(0, 80)}» en «${e.listName}»`,
                body: 'Lo abrió desde su portal.',
                ctx: created,
                excludeGuests: true,
            });
            return;
        }
        const ctx = await this.recordCtx(e.tenantId, e.listId, e.recordId);
        if (!ctx) return;
        // Lo que hace el CLIENTE desde su portal se nombra como tal: el equipo
        // tiene que distinguir de un vistazo «el cliente comentó».
        const actorName =
            e.type === 'comment' && e.fromClient
                ? clientLabel(e.clientName)
                : e.type === 'comment' && e.fromAutomation
                  ? `La ${automationCommentAuthor(e.fromAutomation.name).replace(/^A/, 'a')}`
                  : await this.userName(e.actorId);
        if (e.type === 'comment') {
            // v0.1.466 — un comentario de una automatización no tiene persona
            // detrás (`actorId` = 0): el aviso no lleva actor (la columna
            // apunta a una cuenta) y nadie queda «siguiendo» por él.
            const commentActor = e.actorId > 0 ? e.actorId : null;
            // Al cliente no se lo pone a seguir: no es del equipo, no recibe avisos.
            if (!e.fromClient) await this.follow(e.tenantId, e.listId, e.recordId, [e.actorId]);
            const snippet = e.body.replace(/\s+/g, ' ').trim().slice(0, 240);
            const followers = await this.followerIds(e.tenantId, e.recordId);
            const participants = e.parentId !== undefined ? await this.threadParticipants(e.tenantId, e.parentId) : [];
            const guests = await this.guestsWhoSee(e.tenantId, e.commentId, [...e.mentioned, ...participants, ...followers]);
            const teamReached = await this.deliverCommentMentions(e, { ctx, actorName, actorId: commentActor, guests });
            // v0.1.291 — una RESPUESTA: quienes escribieron en ese hilo (el
            // raíz y las otras respuestas) reciben «respondió», que es más
            // directo que el aviso genérico a los seguidores.
            let replied: number[] = [];
            if (e.parentId !== undefined) {
                replied = participants.filter((u) => !e.mentioned.includes(u));
                await this.deliver(e.tenantId, 'reply', replied, {
                    listId: e.listId,
                    recordId: e.recordId,
                    actorId: commentActor,
                    title: (recordTitle: string) => notificationTitle('reply', { actorName, recordTitle }),
                    ctx,
                    body: snippet,
                    commentId: e.commentId,
                    guests,
                });
            }
            await this.deliver(
                e.tenantId,
                'comment',
                followers.filter((u) => !e.mentioned.includes(u) && !replied.includes(u) && !teamReached.includes(u)),
                {
                    listId: e.listId,
                    recordId: e.recordId,
                    actorId: commentActor,
                    title: (recordTitle: string) => notificationTitle('comment', { actorName, recordTitle }),
                    ctx,
                    body: snippet,
                    commentId: e.commentId,
                    guests,
                },
            );
            return;
        }
        if (e.type === 'comment_mention') {
            const guests = await this.guestsWhoSee(e.tenantId, e.commentId, e.mentioned);
            await this.deliverCommentMentions(e, { ctx, actorName, actorId: e.actorId > 0 ? e.actorId : null, guests });
            return;
        }
        if (e.type === 'comment_assigned') {
            // v0.1.507 (C11) — a quien le asignaron el comentario (con el ACL
            // del registro en `deliver`); queda siguiendo el registro.
            await this.follow(e.tenantId, e.listId, e.recordId, [e.assigneeId]);
            await this.deliver(e.tenantId, 'assigned', [e.assigneeId], {
                listId: e.listId,
                recordId: e.recordId,
                actorId: e.actorId > 0 ? e.actorId : null,
                title: (recordTitle: string) => commentAssignedTitle(actorName, recordTitle),
                ctx,
                body: e.body.replace(/\s+/g, ' ').trim().slice(0, 240),
            });
            return;
        }
        if (e.type === 'checklist_assigned') {
            // A9 — un aviso por persona con lo que le tocó (uno o varios ítems).
            const byUser = new Map<number, Array<{ text: string; checklist: string }>>();
            for (const a of e.assignments) byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), { text: a.text, checklist: a.checklist }]);
            for (const [userId, items] of byUser) {
                await this.deliver(e.tenantId, 'assigned', [userId], {
                    listId: e.listId,
                    recordId: e.recordId,
                    actorId: e.actorId > 0 ? e.actorId : null,
                    title: (recordTitle: string) => checklistAssignedTitle(e.actorId > 0 ? actorName : null, items, recordTitle),
                    ctx,
                    body: checklistAssignedBody(items),
                });
            }
            return;
        }
        await this.deliver(e.tenantId, 'mention', e.userIds, {
            listId: e.listId,
            recordId: e.recordId,
            actorId: e.actorId,
            title: (recordTitle: string) => notificationTitle('mention', { actorName, recordTitle, source: 'description' }),
            ctx,
            body: e.snippet,
        });
        // C1 — equipos mencionados en la descripción (los que se sumaron).
        if (e.teamIds && e.teamIds.length > 0 && this.teams) {
            const teamIds = e.teamIds;
            const { infos, members } = await this.tenantDb.withTenant(e.tenantId, async (tx) => ({
                infos: await this.teams!.infos(tx, e.tenantId, teamIds),
                members: await this.teams!.membersOf(tx, e.tenantId, teamIds),
            }));
            const reached = new Set(e.userIds);
            for (const t of teamIds) {
                const info = infos.get(t);
                if (!info) continue;
                const to = (members.get(t) ?? []).filter((u) => !reached.has(u));
                to.forEach((u) => reached.add(u));
                await this.deliver(e.tenantId, 'mention', to, {
                    listId: e.listId,
                    recordId: e.recordId,
                    actorId: e.actorId,
                    title: (recordTitle: string) => teamMentionTitle(actorName, recordTitle, info.name, 'description'),
                    ctx,
                    body: e.snippet,
                });
            }
        }
    }

    async onRecordChange(c: RecordChange): Promise<void> {
        // D5 — la agenda avisa con su propio texto (evento `booking` del NotifyHub).
        if (c.origin === 'booking') return;
        const actorId = c.actorId ?? 0;
        // Con la lista y los campos que trae el aviso no hace falta releer nada.
        const ctx = c.list && c.fields ? ctxFrom(c.list, [...c.fields], c.recordId, c.after) : await this.recordCtx(c.tenantId, c.listId, c.recordId);
        if (!ctx) return;
        const userFieldIds = ctx.fields.filter((f) => f.type === 'user').map((f) => f.id);
        const assigned = newlyAssigned(userFieldIds, c.before, c.after).filter((u) => u !== actorId);
        // v0.1.392 — el nombre de quien lo hizo se busca sólo si hay a quién
        // avisar (antes, una consulta en cada edición de cada registro).
        let actorNameP: Promise<string | null> | null = null;
        const actorNameOf = (): Promise<string | null> =>
            (actorNameP ??= (async () => {
                const name = actorId > 0 ? await this.userName(actorId) : null;
                return c.viaPortal ? clientLabel(name) : name;
            })());

        if (c.kind === 'created' && actorId > 0 && !c.viaPortal) await this.follow(c.tenantId, c.listId, c.recordId, [actorId]);
        if (assigned.length > 0) {
            await this.follow(c.tenantId, c.listId, c.recordId, assigned);
            const assigner = await actorNameOf();
            await this.deliver(c.tenantId, 'assigned', assigned, {
                listId: c.listId,
                recordId: c.recordId,
                actorId: actorId > 0 ? actorId : null,
                title: (recordTitle: string) => notificationTitle('assigned', { actorName: assigner, recordTitle }),
                ctx,
                body: `En «${ctx.list.name}»`,
            });
        }
        // C1 — asignado a un EQUIPO: avisa a sus personas (sin quien lo hizo ni
        // quien ya recibió «te asignó» por un campo Persona).
        const teamFieldIds = ctx.fields.filter((f) => f.type === 'team').map((f) => f.id);
        const newTeams = teamFieldIds.length > 0 ? newlyAssignedTeams(teamFieldIds, c.before, c.after) : [];
        if (newTeams.length > 0 && this.teams) {
            const { infos, members } = await this.tenantDb.withTenant(c.tenantId, async (tx) => ({
                infos: await this.teams!.infos(tx, c.tenantId, newTeams),
                members: await this.teams!.membersOf(tx, c.tenantId, newTeams),
            }));
            const reached = new Set(assigned);
            for (const t of newTeams) {
                const info = infos.get(t);
                if (!info) continue;
                const to = (members.get(t) ?? []).filter((u) => u !== actorId && !reached.has(u));
                to.forEach((u) => reached.add(u));
                const assigner = await actorNameOf();
                await this.deliver(c.tenantId, 'team_assigned', to, {
                    listId: c.listId,
                    recordId: c.recordId,
                    actorId: actorId > 0 ? actorId : null,
                    title: (recordTitle: string) => teamAssignedTitle(assigner, recordTitle, info.name),
                    ctx,
                    body: `En «${ctx.list.name}»`,
                });
            }
        }
        if (c.kind === 'created') return;

        // SEC — los ids salen de los datos del registro: sólo personas de ESTA empresa.
        const names = new Map(
            [...(await memberNames(this.db, c.tenantId, this.userValues(ctx.fields, c.before, c.after)))].map(([id, u]) => [id, u.name.trim() || u.email]),
        );
        const summary = changeSummary(ctx.fields, c.before, c.after, names);
        if (summary.fieldIds.length === 0) return;
        const followers = (await this.followerIds(c.tenantId, c.recordId)).filter((u) => !assigned.includes(u) && u !== actorId);
        if (followers.length === 0) return;
        const changer = await actorNameOf();
        await this.deliver(c.tenantId, 'update', followers, {
            listId: c.listId,
            recordId: c.recordId,
            actorId: actorId > 0 ? actorId : null,
            title: (recordTitle: string) => notificationTitle('update', { actorName: changer, recordTitle }),
            // El resumen se arma POR destinatario, sólo con los campos que esa
            // persona puede ver: un campo oculto para su rol no viaja ni con su
            // nombre ni con sus valores, y si no cambió nada visible no se le avisa.
            body: (hidden: ReadonlySet<number>) => {
                if (hidden.size === 0) return summary.text;
                const own = changeSummary(
                    ctx.fields.filter((f) => !hidden.has(f.id)),
                    c.before,
                    c.after,
                    names,
                );
                return own.fieldIds.length > 0 ? own.text : null;
            },
            ctx,
            coalesce: true,
        });
    }

    /**
     * La mención de un comentario (al publicarlo o al editarlo): a las personas
     * nombradas y a las de los equipos `@ventas` (C1: las que pueden ver el
     * registro; nunca quien escribió ni quien ya la recibió directa). Devuelve
     * a quiénes les tocó por un equipo.
     */
    private async deliverCommentMentions(
        e: Extract<NotifyEvent, { type: 'comment' | 'comment_mention' }>,
        by: { ctx: RecordCtx; actorName: string | null; actorId: number | null; guests: ReadonlySet<number> | undefined },
    ): Promise<number[]> {
        const { ctx, actorName, actorId, guests } = by;
        const common = {
            listId: e.listId,
            recordId: e.recordId,
            actorId,
            ctx,
            body: e.body.replace(/\s+/g, ' ').trim().slice(0, 240),
            commentId: e.commentId,
            guests,
        };
        await this.deliver(e.tenantId, 'mention', e.mentioned, {
            ...common,
            title: (recordTitle: string) => notificationTitle('mention', { actorName, recordTitle, source: 'comment' }),
        });
        const teamReached: number[] = [];
        for (const t of e.mentionedTeams ?? []) {
            const to = t.userIds.filter((u) => !e.mentioned.includes(u) && !teamReached.includes(u));
            teamReached.push(...to);
            await this.deliver(e.tenantId, 'mention', to, {
                ...common,
                title: (recordTitle: string) => teamMentionTitle(actorName, recordTitle, t.name, 'comment'),
            });
        }
        return teamReached;
    }

    /** Quiénes escribieron en un hilo: el raíz (aunque se haya borrado) y las respuestas vivas. */
    private async threadParticipants(tenantId: number, rootId: number): Promise<number[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .selectDistinct({ userId: comments.userId })
                .from(comments)
                .where(
                    and(
                        eq(comments.tenantId, tenantId),
                        or(eq(comments.id, rootId), and(eq(comments.parentId, rootId), isNull(comments.deletedAt))),
                    ),
                ),
        );
        return rows.map((r) => r.userId);
    }

    // ─────────────────────────── Entrega ───────────────────────────

    /**
     * Escribe un aviso por destinatario (miembro de la empresa, no cliente, no
     * desactivado, que PUEDE ver el registro, que no es quien lo hizo), avisa
     * por realtime a su bandeja y, si sus preferencias lo piden, manda el
     * correo. Devuelve cuántos avisos quedaron.
     */
    async deliver(
        tenantId: number,
        kind: NotificationKind,
        rawRecipients: readonly number[],
        n: {
            listId: number | null;
            recordId: number | null;
            actorId: number | null;
            /**
             * Con `ctx`, una función: recibe el título del registro TAL COMO LO
             * VE ese destinatario («Registro #12» si el campo de título está
             * oculto para él).
             */
            title: string | ((recordTitle: string, hiddenFieldIds: ReadonlySet<number>) => string);
            /**
             * Con `ctx`, puede ser una función de los campos OCULTOS para ese
             * destinatario (ids); `null` = no hay nada que contarle.
             */
            body: string | ((hiddenFieldIds: ReadonlySet<number>) => string | null);
            /** La lista y los campos del registro: para armar el aviso por destinatario. */
            ctx?: RecordCtx;
            coalesce?: boolean;
            /** v0.1.525 — el comentario del que habla: el push y el correo llevan a él, no al tope de la ficha. */
            commentId?: number;
            /**
             * C5 — el correo con botones propios (Aprobar / Rechazar / Abrir):
             * rutas de la app (`/approvals/12?d=approve`) que se arman sobre el
             * dominio de la empresa. Llevan a la app, nunca deciden solas.
             */
            mail?: { actions: Array<{ label: string; path: string; tone?: 'primary' | 'danger' | 'neutral' }> };
            /** v0.1.455 — a quiénes les quedó el aviso (el historial de la automatización los nombra). */
            onDelivered?: (userIds: number[]) => void;
            /** v0.1.455 — sin invitados (un aviso de automatización es del equipo). */
            excludeGuests?: boolean;
            /** v0.1.525 — de los invitados, sólo éstos (los que ven el comentario que se avisa). */
            guests?: ReadonlySet<number>;
        },
    ): Promise<number> {
        const ids = [...new Set(rawRecipients)].filter((u) => Number.isInteger(u) && u > 0 && u !== n.actorId).slice(0, MAX_RECIPIENTS);
        if (ids.length === 0) return 0;
        const recipients = (await this.recipients(tenantId, ids)).filter(
            (r) => r.role !== 'guest' || (!n.excludeGuests && (n.guests === undefined || n.guests.has(r.userId))),
        );
        // C3 — a un invitado le cuenta el registro suelto que le compartieron.
        const guestShares =
            n.recordId !== null && recipients.some((r) => r.role === 'guest')
                ? await this.guestSharesOf(tenantId, n.recordId, recipients.filter((r) => r.role === 'guest').map((r) => r.userId))
                : new Map<number, GuestShare>();
        // El ACL del registro para TODOS los destinatarios en una sola lectura
        // (antes un `records.get` completo por persona).
        const viewers =
            n.listId !== null && n.recordId !== null
                ? await this.records.viewersOf(
                      tenantId,
                      n.listId,
                      n.recordId,
                      recipients.map((r) => {
                          const share = guestShares.get(r.userId);
                          return {
                              userId: r.userId,
                              role: r.role,
                              teamIds: r.teamIds,
                              customRoleId: r.customRoleId,
                              ...(share && n.recordId !== null ? { shares: new Map([[n.recordId, share]]) } : {}),
                          };
                      }),
                  )
                : null;
        const canView: Recipient[] = recipients.filter((r) => viewers === null || viewers.has(r.userId));
        if (canView.length === 0) return 0;

        // El texto del aviso por destinatario: lo que está oculto para SU rol
        // (o su acceso propio en la lista) no viaja — ni el título del
        // registro si el campo de título le está oculto, ni un campo oculto
        // en el resumen de cambios. Vale para la campana, el push, el correo y
        // el resumen diario (que reusa lo guardado).
        const texts = new Map<number, { title: string; body: string }>();
        const bySignature = new Map<string, { title: string; body: string } | null>();
        const titleFieldId = n.ctx ? resolveTitleFieldId(n.ctx.fields, n.ctx.list.settings as Record<string, unknown>) : null;
        for (const r of canView) {
            const hidden = n.ctx ? this.hiddenFor(n.ctx, r, n.recordId !== null ? guestShares.get(r.userId) : undefined, n.recordId) : NO_HIDDEN;
            const signature = hidden.size === 0 ? '' : [...hidden].sort((a, b) => a - b).join(',');
            let text = bySignature.get(signature);
            if (text === undefined) {
                const recordTitle =
                    n.ctx && titleFieldId !== null && hidden.has(titleFieldId) ? `Registro #${n.recordId ?? ''}`.trim() : (n.ctx?.title ?? '');
                const title = typeof n.title === 'function' ? n.title(recordTitle, hidden) : n.title;
                const rawBody = typeof n.body === 'function' ? n.body(hidden) : n.body;
                text = rawBody === null ? null : { title, body: rawBody.slice(0, 2000) };
                bySignature.set(signature, text);
            }
            if (text) texts.set(r.userId, text);
        }
        const allowed: Recipient[] = canView.filter((r) => texts.has(r.userId));
        if (allowed.length === 0) return 0;
        n.onDelivered?.(allowed.map((r) => r.userId));

        await this.tenantDb.withTenant(tenantId, async (tx) => {
            for (const r of allowed) {
                if (n.coalesce && n.recordId !== null) {
                    const [prev] = await tx
                        .select({ id: notifications.id })
                        .from(notifications)
                        .where(
                            and(
                                eq(notifications.tenantId, tenantId),
                                eq(notifications.userId, r.userId),
                                eq(notifications.recordId, n.recordId),
                                eq(notifications.kind, kind),
                                isNull(notifications.readAt),
                                sql`${notifications.createdAt} > ${new Date(Date.now() - COALESCE_MS)}`,
                            ),
                        )
                        .orderBy(desc(notifications.id))
                        .limit(1);
                    if (prev) {
                        await tx
                            .update(notifications)
                            .set({ title: texts.get(r.userId)!.title, body: texts.get(r.userId)!.body, actorId: n.actorId, createdAt: new Date() })
                            .where(eq(notifications.id, prev.id));
                        continue;
                    }
                }
                await tx.insert(notifications).values({
                    tenantId,
                    userId: r.userId,
                    kind,
                    listId: n.listId,
                    recordId: n.recordId,
                    actorId: n.actorId,
                    title: texts.get(r.userId)!.title,
                    body: texts.get(r.userId)!.body,
                });
            }
        });
        for (const r of allowed) this.realtime.notifications(tenantId, r.userId);

        // H1 — push: el MISMO aviso (título, una línea y el enlace), a quien lo
        // pidió para este tipo, de los MISMOS destinatarios que la campana. Nunca
        // a un invitado ni a un cliente del portal: el push es del equipo.
        // Un fallo del canal no tumba la bandeja ni el correo.
        const pushTo = allowed.filter((r) => r.role !== 'guest' && r.role !== 'client');
        if (this.push && pushTo.length > 0) {
            // Un envío por cada texto distinto (casi siempre, uno solo).
            const groups = groupBy(pushTo, (r) => `${texts.get(r.userId)!.title}\u0000${texts.get(r.userId)!.body}`);
            for (const group of groups.values()) {
                const text = texts.get(group[0]!.userId)!;
                await this.push
                    .deliver(tenantId, group, { kind, listId: n.listId, recordId: n.recordId, commentId: n.commentId, title: text.title, body: text.body })
                    .catch((err) => this.logger.warn(`Push de aviso: ${String(err)}`));
            }
        }

        const mailTo = allowed.filter((r) => r.prefs.email[kind]);
        if (mailTo.length > 0) {
            const links = await this.links(tenantId, n.listId);
            const company = await this.tenantName(tenantId);
            for (const r of mailTo) {
                if (!(await this.underMailCap(tenantId, r.userId))) continue;
                const content = notificationEmail({
                    company,
                    title: texts.get(r.userId)!.title,
                    body: texts.get(r.userId)!.body,
                    link:
                        kind === 'failure'
                            ? `${links.base}/#/settings?s=problemas`
                            : kind === 'job'
                              ? `${links.base}/#/jobs`
                            : n.recordId !== null && links.listSlug
                              ? `${links.base}/#/lists/${links.listSlug}/records/${n.recordId}${n.commentId ? `?comment=${n.commentId}` : ''}`
                              : `${links.base}/#/my-work`,
                    settingsLink: links.settings,
                    ...(kind === 'failure' ? { cta: 'Ver el problema' } : {}),
                    ...(n.mail ? { actions: n.mail.actions.map((a) => ({ label: a.label, link: `${links.base}/#${a.path}`, tone: a.tone })) } : {}),
                });
                // v0.1.285 — el aviso de una FALLA sale por el correo de la
                // plataforma: si lo que falla es el correo de la empresa, por
                // ahí no llegaría nunca (y tampoco gasta su cuota).
                await this.mail
                    .enqueue({ ...(kind === 'failure' ? {} : { tenantId }), to: r.email, ...content })
                    .catch((err) => this.logger.warn(`Correo de aviso a ${r.userId}: ${String(err)}`));
            }
        }
        return allowed.length;
    }

    /**
     * v0.1.455 — «Avisar en la app» de una automatización: el aviso (campana,
     * push y, si la persona lo pidió, correo) a las personas elegidas que
     * PUEDEN ver el registro — nunca a un invitado ni a un cliente del portal.
     * El título y el texto se arman por destinatario sin los campos que tiene
     * ocultos (`render(plantilla, ocultos)`). Con `dryRun` sólo dice a quiénes
     * les llegaría («Probar»). Devuelve los ids de quienes lo recibieron.
     */
    async automationNotice(
        tenantId: number,
        n: {
            listId: number;
            recordId: number;
            userIds: readonly number[];
            title: (hiddenFieldIds: ReadonlySet<number>) => string;
            body: (hiddenFieldIds: ReadonlySet<number>) => string;
            dryRun?: boolean;
        },
    ): Promise<number[]> {
        const ids = [...new Set(n.userIds)].filter((u) => Number.isInteger(u) && u > 0).slice(0, MAX_RECIPIENTS);
        if (ids.length === 0) return [];
        if (n.dryRun) {
            const recipients = (await this.recipients(tenantId, ids)).filter((r) => r.role !== 'guest');
            const viewers = await this.records.viewersOf(
                tenantId,
                n.listId,
                n.recordId,
                recipients.map((r) => ({ userId: r.userId, role: r.role, teamIds: r.teamIds, customRoleId: r.customRoleId })),
            );
            return recipients.filter((r) => viewers.has(r.userId)).map((r) => r.userId);
        }
        const ctx = await this.recordCtx(tenantId, n.listId, n.recordId);
        if (!ctx) return [];
        let delivered: number[] = [];
        await this.deliver(tenantId, 'automation', ids, {
            listId: n.listId,
            recordId: n.recordId,
            actorId: null,
            ctx,
            title: (_recordTitle, hidden) => n.title(hidden).slice(0, 280) || 'Aviso de una automatización',
            body: (hidden) => n.body(hidden),
            excludeGuests: true,
            onDelivered: (got) => {
                delivered = got;
            },
        });
        return delivered;
    }

    /** v0.1.455 — los nombres de unas personas (para el historial de una automatización). */
    async namesOf(ids: number[]): Promise<Map<number, string>> {
        return this.userNames(ids);
    }

    /**
     * Los campos de la lista que ESTE destinatario no puede ver: los ocultos
     * para su rol / rol propio / equipos / acceso propio, lo que un invitado
     * nunca ve, y los calculados que dependen de alguno de ésos.
     */
    private hiddenFor(
        ctx: RecordCtx,
        r: Recipient,
        share: GuestShare | undefined,
        recordId: number | null,
    ): ReadonlySet<number> {
        const settings = ctx.list.settings as Record<string, unknown>;
        const subject: AclSubject = {
            userId: r.userId,
            role: r.role,
            teamIds: r.teamIds,
            customRoleId: r.customRoleId,
            ...(share && recordId !== null ? { shares: new Map([[recordId, share]]) } : {}),
        };
        const slugs = effectivePermissions(settings, subject).fields_hidden;
        const ids = new Set<number>(guestExtraHidden(ctx.fields, subject));
        if (slugs.length > 0) for (const f of ctx.fields) if (slugs.includes(f.slug)) ids.add(f.id);
        return ids.size === 0 ? NO_HIDDEN : withDependentComputed(ctx.fields, ids);
    }

    private async underMailCap(tenantId: number, userId: number): Promise<boolean> {
        const key = `notifmail:${tenantId}:${userId}:${Math.floor(Date.now() / 3_600_000)}`;
        try {
            const n = await incrWithTtl(this.redis, key, 3700);
            return n <= MAIL_PER_HOUR;
        } catch {
            return true;
        }
    }

    /**
     * C3 — el acceso de cada invitado a ESTE registro (si se lo compartieron
     * suelto), recortado a lo que hoy puede quien lo compartió (v0.1.525).
     */
    private async guestSharesOf(tenantId: number, recordId: number, userIds: number[]): Promise<Map<number, GuestShare>> {
        const byUser = await this.tenantDb.withTenant(tenantId, (tx) => loadGuestShares(tx, tenantId, userIds, recordId));
        const out = new Map<number, GuestShare>();
        for (const [userId, shares] of byUser) {
            const share = shares.get(recordId);
            if (share) out.set(userId, share);
        }
        return out;
    }

    /**
     * v0.1.525 — De estas personas, los INVITADOS que ven este comentario: a un
     * invitado no le llega el aviso (ni el correo) de uno interno. Sin saber qué
     * comentario es, ninguno.
     */
    private async guestsWhoSee(tenantId: number, commentId: number | undefined, userIds: readonly number[]): Promise<Set<number>> {
        const ids = [...new Set(userIds)].filter((n) => Number.isInteger(n) && n > 0);
        if (commentId === undefined || ids.length === 0) return new Set();
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const guests = await tx
                .select({ userId: memberships.userId })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'guest'), inArray(memberships.userId, ids)));
            const out = new Set<number>();
            for (const g of guests) {
                const [hit] = await tx
                    .select({ id: comments.id })
                    .from(comments)
                    .where(and(eq(comments.tenantId, tenantId), eq(comments.id, commentId), commentsVisibleTo({ userId: g.userId, role: 'guest' })))
                    .limit(1);
                if (hit) out.add(g.userId);
            }
            return out;
        });
    }

    private async recipients(tenantId: number, ids: number[]): Promise<Recipient[]> {
        const { rows, teamsOf } = await this.tenantDb.withTenant(tenantId, async (tx) => ({
            rows: await tx
                .select({
                    userId: memberships.userId,
                    role: memberships.role,
                    customRoleId: memberships.customRoleId,
                    settings: memberships.settings,
                    email: users.email,
                    disabledAt: users.disabledAt,
                })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.userId, ids))),
            // C1 — el acceso por equipo cuenta para decidir si ve el registro.
            teamsOf: this.teams ? await this.teams.teamIdsByUser(tx, tenantId, ids) : new Map<number, number[]>(),
        }));
        return rows
            .filter((r) => r.role !== 'client' && !r.disabledAt)
            .map((r) => ({
                userId: r.userId,
                role: r.role as Role,
                email: r.email,
                prefs: readNotificationPrefs((r.settings as Record<string, unknown> | null)?.notifications),
                teamIds: teamsOf.get(r.userId) ?? [],
                customRoleId: r.customRoleId ?? null,
            }));
    }

    // ─────────────────────────── Bandeja ───────────────────────────

    async list(tenantId: number, userId: number, q: ListNotificationsQuery): Promise<NotificationsPage> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: notifications.id,
                    kind: notifications.kind,
                    listId: notifications.listId,
                    listSlug: lists.slug,
                    listName: lists.name,
                    recordId: notifications.recordId,
                    actorId: notifications.actorId,
                    actorName: users.name,
                    title: notifications.title,
                    body: notifications.body,
                    readAt: notifications.readAt,
                    createdAt: notifications.createdAt,
                })
                .from(notifications)
                .leftJoin(lists, eq(lists.id, notifications.listId))
                .leftJoin(users, eq(users.id, notifications.actorId))
                .where(
                    and(
                        eq(notifications.tenantId, tenantId),
                        eq(notifications.userId, userId),
                        q.before ? lt(notifications.id, q.before) : undefined,
                        q.unread ? isNull(notifications.readAt) : undefined,
                    ),
                )
                .orderBy(desc(notifications.id))
                .limit(q.limit + 1),
        );
        const unread = await this.unreadCount(tenantId, userId);
        const page = rows.slice(0, q.limit);
        return {
            items: page.map(
                (r): NotificationDto => ({
                    id: r.id,
                    kind: r.kind as NotificationKind,
                    list_id: r.listId,
                    list_slug: r.listSlug ?? null,
                    list_name: r.listName ?? null,
                    record_id: r.recordId,
                    actor_id: r.actorId,
                    actor_name: r.actorName ?? null,
                    title: r.title,
                    body: r.body,
                    read_at: r.readAt?.toISOString() ?? null,
                    created_at: r.createdAt.toISOString(),
                }),
            ),
            unread,
            next_cursor: rows.length > q.limit ? (page[page.length - 1]?.id ?? null) : null,
        };
    }

    async unreadCount(tenantId: number, userId: number): Promise<number> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ n: sql<number>`count(*)::int` })
                .from(notifications)
                .where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId), isNull(notifications.readAt))),
        );
        return row?.n ?? 0;
    }

    async markRead(tenantId: number, userId: number, input: MarkNotificationsInput): Promise<{ unread: number }> {
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(notifications)
                .set({ readAt: new Date() })
                .where(
                    and(
                        eq(notifications.tenantId, tenantId),
                        eq(notifications.userId, userId),
                        isNull(notifications.readAt),
                        'ids' in input ? inArray(notifications.id, input.ids) : undefined,
                    ),
                ),
        );
        this.realtime.notifications(tenantId, userId);
        return { unread: await this.unreadCount(tenantId, userId) };
    }

    // ─────────────────────────── Preferencias ───────────────────────────

    async getPrefs(tenantId: number, userId: number): Promise<NotificationPrefs> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1),
        );
        return readNotificationPrefs((row?.settings as Record<string, unknown> | undefined)?.notifications);
    }

    async setPrefs(tenantId: number, userId: number, raw: UpdateNotificationPrefsInput): Promise<NotificationPrefs> {
        const input = updateNotificationPrefsSchema.parse(raw);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1);
            if (!row) throw new NotFoundException({ code: 'not_member', message: 'No eres miembro de esta empresa', data: { status: 404 } });
            const settings = { ...((row.settings as Record<string, unknown>) ?? {}) };
            const current = readNotificationPrefs(settings.notifications);
            const next = readNotificationPrefs({
                ...current,
                ...input,
                email: { ...current.email, ...(input.email ?? {}) },
                push: { ...current.push, ...(input.push ?? {}) },
                digest_days: input.digest_days ? [...new Set(input.digest_days)].sort() : current.digest_days,
            });
            settings.notifications = next;
            await tx
                .update(memberships)
                .set({ settings, updatedAt: new Date() })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return next;
        });
    }

    // ─────────────────────────── Seguir ───────────────────────────

    async followState(tenantId: number, userId: number, recordId: number): Promise<FollowStateDto> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ userId: recordFollows.userId })
                .from(recordFollows)
                .where(and(eq(recordFollows.tenantId, tenantId), eq(recordFollows.recordId, recordId))),
        );
        return { following: rows.some((r) => r.userId === userId), followers: rows.length };
    }

    async setFollowing(
        tenantId: number,
        actor: AclSubject,
        listIdOrSlug: string,
        recordId: number,
        following: boolean,
    ): Promise<FollowStateDto> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        // Sólo se sigue lo que se puede ver (404 si no).
        await this.records.get(tenantId, actor, String(list.id), recordId);
        if (following) await this.follow(tenantId, list.id, recordId, [actor.userId]);
        else
            await this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .delete(recordFollows)
                    .where(and(eq(recordFollows.tenantId, tenantId), eq(recordFollows.userId, actor.userId), eq(recordFollows.recordId, recordId))),
            );
        return this.followState(tenantId, actor.userId, recordId);
    }

    private async follow(tenantId: number, listId: number, recordId: number, userIds: number[]): Promise<void> {
        const ids = [...new Set(userIds)].filter((u) => u > 0);
        if (ids.length === 0) return;
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            const members = await tx
                .select({ userId: memberships.userId, role: memberships.role })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.userId, ids)));
            const ok = members.filter((m) => m.role !== 'client').map((m) => m.userId);
            if (ok.length === 0) return;
            await tx
                .insert(recordFollows)
                .values(ok.map((userId) => ({ tenantId, userId, listId, recordId })))
                .onConflictDoNothing();
        });
    }

    private async followerIds(tenantId: number, recordId: number): Promise<number[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ userId: recordFollows.userId })
                .from(recordFollows)
                .where(and(eq(recordFollows.tenantId, tenantId), eq(recordFollows.recordId, recordId))),
        );
        return rows.map((r) => r.userId);
    }

    // ─────────────────────────── Pedir mejorar el plan ───────────────────────────

    /**
     * v0.1.505 (I13) — Alguien que NO administra choca con un módulo o un
     * límite del plan y pulsa «Pedírselo al administrador»: un aviso a cada
     * admin de la empresa. Un pedido por persona y motivo al día (el segundo
     * clic no vuelve a avisar).
     */
    async requestUpgrade(tenantId: number, actorId: number, input: UpgradeRequestInput): Promise<UpgradeRequestResult> {
        const what = input.module ? `m:${input.module}` : input.limit ? `l:${input.limit}` : 'plan';
        try {
            const n = await incrWithTtl(this.redis, `upgradereq:${tenantId}:${actorId}:${what}`, 86_400);
            if (n > 1) return { notified: 0, already: true };
        } catch {
            // Sin Redis no hay tope: mejor un aviso de más que uno perdido.
        }
        const admins = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ userId: memberships.userId })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'admin'))),
        );
        const who = (await this.namesOf([actorId])).get(actorId) ?? 'Alguien del equipo';
        const subject = input.module
            ? `usar «${planModuleLabel(input.module)}»`
            : input.limit
              ? `tener ${PLAN_LIMIT_LABELS[input.limit]}`
              : 'mejorar el plan';
        const notified = await this.deliver(
            tenantId,
            'plan',
            admins.map((a) => a.userId),
            {
                listId: null,
                recordId: null,
                actorId,
                title: `${who} pide mejorar el plan para ${subject}`,
                body: 'El plan actual no lo incluye. Abre Suscripción para ver qué plan lo trae y pagarlo en el momento.',
                mail: { actions: [{ label: 'Ver planes', path: '/settings?s=suscripcion', tone: 'primary' }] },
            },
        );
        return { notified, already: false };
    }

    // ─────────────────────────── Recordatorios ───────────────────────────

    async createReminder(tenantId: number, actor: AclSubject, input: CreateReminderInput): Promise<ReminderDto> {
        let listId: number | null = null;
        if (input.record_id !== undefined) {
            if (input.list_id === undefined) {
                throw new BadRequestException({ code: 'list_required', message: 'Falta la lista del registro', data: { status: 400 } });
            }
            const list = await this.lists.get(tenantId, String(input.list_id));
            await this.records.get(tenantId, actor, String(list.id), input.record_id);
            listId = list.id;
        }
        const at = new Date(input.remind_at);
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .insert(reminders)
                .values({ tenantId, userId: actor.userId, listId, recordId: input.record_id ?? null, remindAt: at, note: input.note })
                .returning({ id: reminders.id }),
        );
        const all = await this.listReminders(tenantId, actor, { includeDone: true });
        return all.find((r) => r.id === row!.id)!;
    }

    async updateReminder(
        tenantId: number,
        actor: AclSubject,
        id: number,
        input: UpdateReminderInput,
    ): Promise<ReminderDto> {
        const patch: Partial<typeof reminders.$inferInsert> = {};
        if (input.note !== undefined) patch.note = input.note;
        if (input.remind_at !== undefined) {
            patch.remindAt = new Date(input.remind_at);
            // Reprogramar = vuelve a sonar.
            patch.firedAt = null;
        }
        if (input.done !== undefined) patch.doneAt = input.done ? new Date() : null;
        const updated = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(reminders)
                .set(patch)
                .where(and(eq(reminders.tenantId, tenantId), eq(reminders.userId, actor.userId), eq(reminders.id, id)))
                .returning({ id: reminders.id }),
        );
        if (updated.length === 0) throw new NotFoundException({ code: 'reminder_not_found', message: 'Recordatorio no encontrado', data: { status: 404 } });
        const all = await this.listReminders(tenantId, actor, { includeDone: true });
        return all.find((r) => r.id === id)!;
    }

    async removeReminder(tenantId: number, userId: number, id: number): Promise<void> {
        const out = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .delete(reminders)
                .where(and(eq(reminders.tenantId, tenantId), eq(reminders.userId, userId), eq(reminders.id, id)))
                .returning({ id: reminders.id }),
        );
        if (out.length === 0) throw new NotFoundException({ code: 'reminder_not_found', message: 'Recordatorio no encontrado', data: { status: 404 } });
    }

    async listReminders(
        tenantId: number,
        actor: AclSubject,
        opts: { includeDone?: boolean; recordId?: number } = {},
        schema?: WorkSchema,
    ): Promise<ReminderDto[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: reminders.id,
                    listId: reminders.listId,
                    listSlug: lists.slug,
                    listName: lists.name,
                    recordId: reminders.recordId,
                    remindAt: reminders.remindAt,
                    note: reminders.note,
                    firedAt: reminders.firedAt,
                    doneAt: reminders.doneAt,
                    createdAt: reminders.createdAt,
                })
                .from(reminders)
                .leftJoin(lists, eq(lists.id, reminders.listId))
                .where(
                    and(
                        eq(reminders.tenantId, tenantId),
                        eq(reminders.userId, actor.userId),
                        opts.includeDone ? undefined : isNull(reminders.doneAt),
                        opts.recordId !== undefined ? eq(reminders.recordId, opts.recordId) : undefined,
                    ),
                )
                .orderBy(asc(reminders.remindAt))
                .limit(MAX_ITEMS),
        );
        const refs = rows.flatMap((r) => (r.listId !== null && r.recordId !== null ? [{ listId: r.listId, recordId: r.recordId }] : []));
        const titles = await this.titlesFor(tenantId, actor, refs, schema);
        return rows.map((r) => ({
            id: r.id,
            list_id: r.listId,
            list_slug: r.listSlug ?? null,
            list_name: r.listName ?? null,
            record_id: r.recordId,
            record_title: r.recordId !== null ? (titles.get(r.recordId) ?? null) : null,
            remind_at: r.remindAt.toISOString(),
            note: r.note,
            fired_at: r.firedAt?.toISOString() ?? null,
            done_at: r.doneAt?.toISOString() ?? null,
            created_at: r.createdAt.toISOString(),
        }));
    }

    /**
     * Dispara los recordatorios vencidos (todas las empresas). El `UPDATE …
     * RETURNING` sobre filas sin disparar es lo que hace que con dos nodos
     * cada recordatorio suene una sola vez.
     */
    async reminderTick(now: Date = new Date()): Promise<number> {
        let n = 0;
        // v0.1.393 — tandas hasta vaciar lo vencido (tope por minuto).
        for (let round = 0; round < REMINDER_MAX_ROUNDS; round++) {
            const r = await this.reminderRound(now);
            n += r.sent;
            if (r.taken < REMINDER_BATCH) break;
        }
        return n;
    }

    /**
     * v0.1.393 — El filtro de empresas archivadas va DENTRO de la subconsulta:
     * antes iba afuera, así que los recordatorios vencidos de una empresa
     * archivada (que nunca se marcan) ocupaban las primeras 200 filas para
     * siempre y tapaban a los de las demás.
     */
    private async reminderRound(now: Date): Promise<{ taken: number; sent: number }> {
        const due = await this.db.execute<{ id: number; tenant_id: number; user_id: number; list_id: number | null; record_id: number | null; note: string }>(sql`
            UPDATE reminders r SET fired_at = ${now}
            WHERE r.id IN (
                SELECT x.id FROM reminders x
                WHERE x.fired_at IS NULL AND x.done_at IS NULL AND x.remind_at <= ${now}
                  AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = x.tenant_id AND t.archived_at IS NULL)
                ORDER BY x.remind_at
                LIMIT ${REMINDER_BATCH}
                FOR UPDATE OF x SKIP LOCKED
            )
            AND r.fired_at IS NULL
            RETURNING r.id, r.tenant_id, r.user_id, r.list_id, r.record_id, r.note
        `);
        const rows = (due as unknown as { rows?: unknown[] }).rows ?? (due as unknown as unknown[]);
        let n = 0;
        for (const raw of rows as Array<{ id: number; tenant_id: number; user_id: number; list_id: number | null; record_id: number | null; note: string }>) {
            const tenantId = Number(raw.tenant_id);
            const listId = raw.list_id === null ? null : Number(raw.list_id);
            const recordId = raw.record_id === null ? null : Number(raw.record_id);
            const title = raw.note ? `Recordatorio: ${raw.note.slice(0, 120)}` : 'Recordatorio';
            const body = '';
            if (listId !== null && recordId !== null) {
                const ctx = await this.recordCtx(tenantId, listId, recordId).catch(() => null);
                if (!ctx) continue;
                const reminderCtx = ctx;
                n += await this.deliver(tenantId, 'reminder', [Number(raw.user_id)], {
                    listId,
                    recordId,
                    actorId: null,
                    title: (recordTitle: string) => notificationTitle('reminder', { actorName: null, recordTitle }),
                    body: raw.note,
                    ctx: reminderCtx,
                }).catch((err) => {
                    this.logger.warn(`Recordatorio ${raw.id}: ${String(err)}`);
                    return 0;
                });
                continue;
            }
            n += await this.deliver(tenantId, 'reminder', [Number(raw.user_id)], { listId, recordId, actorId: null, title, body }).catch((err) => {
                this.logger.warn(`Recordatorio ${raw.id}: ${String(err)}`);
                return 0;
            });
        }
        return { taken: rows.length, sent: n };
    }

    // ─────────────────────────── Mi trabajo ───────────────────────────

    async myWork(tenantId: number, actor: AclSubject): Promise<MyWorkDto> {
        const schema = await this.workSchema(tenantId, actor);
        let withAssignee = 0;
        let truncated = false;
        // Por cada lista con un campo persona: «asignado a mí» por alguno que la
        // persona pueda ver, dentro de su alcance de lectura y sin lo terminado.
        // Todas las listas en UNA consulta (antes, un listado completo por lista
        // —cientos de sentencias— y sólo los primeros 100 por id de cada una:
        // el vencido más viejo podía quedar afuera).
        const parts: SQL[] = [];
        const dueCases: SQL[] = [];
        for (const list of schema.lists) {
            const fields = schema.fieldsByList.get(list.id) ?? [];
            if (!fields.some((f) => f.type === 'user')) continue;
            withAssignee++;
            if (withAssignee > MAX_WORK_LISTS) {
                truncated = true;
                continue;
            }
            const view = schema.views.get(list.id);
            if (!view?.mine) continue;
            parts.push(and(eq(records.listId, list.id), view.mine, view.scope, view.notDone)!);
            if (view.due) dueCases.push(sql`WHEN ${list.id} THEN ${view.due}`);
        }
        const assigned: MyWorkItem[] = [];
        if (parts.length > 0) {
            const dueSort = dueCases.length > 0 ? sql`(CASE ${records.listId} ${sql.join(dueCases, sql` `)} END) COLLATE "C"` : null;
            const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
                tx
                    .select({ id: records.id, listId: records.listId, data: records.data })
                    .from(records)
                    .where(and(eq(records.tenantId, tenantId), isNull(records.deletedAt), or(...parts)))
                    .orderBy(...(dueSort ? [sql`${dueSort} ASC NULLS LAST`] : []), asc(records.id))
                    .limit(MAX_ITEMS + 1),
            );
            if (rows.length > MAX_ITEMS) truncated = true;
            for (const r of rows.slice(0, MAX_ITEMS)) {
                const view = schema.views.get(r.listId);
                if (view) assigned.push(this.workItemFor(view, r.id, r.data));
            }
            assigned.sort(byDue);
        }

        // Lo que sigue (los más recientes primero), con el ACL de cada lista.
        const follows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ listId: recordFollows.listId, recordId: recordFollows.recordId })
                .from(recordFollows)
                .where(and(eq(recordFollows.tenantId, tenantId), eq(recordFollows.userId, actor.userId)))
                .orderBy(desc(recordFollows.createdAt))
                .limit(MAX_ITEMS),
        );
        const following: MyWorkItem[] = [];
        for (const { view, id, data } of await this.readableByIds(tenantId, schema, follows)) {
            following.push(this.workItemFor(view, id, data));
        }
        const order = new Map(follows.map((f, i) => [f.recordId, i]));
        following.sort((a, b) => (order.get(a.record_id) ?? 0) - (order.get(b.record_id) ?? 0));

        // C1 — «De mis equipos»: lo asignado a uno de mis equipos por un campo
        // «Equipo» visible, con los mismos filtros (alcance, sin terminados) y
        // grupos por fecha. Lo que ya está en «Asignado a mí» no se repite.
        const teamItems: MyWorkItem[] = [];
        const myTeams = actor.teamIds ?? [];
        if (myTeams.length > 0) {
            const teamParts: SQL[] = [];
            const teamDue: SQL[] = [];
            for (const list of schema.lists) {
                const view = schema.views.get(list.id);
                if (!view?.teamMine) continue;
                teamParts.push(and(eq(records.listId, list.id), view.teamMine, view.scope, view.notDone)!);
                if (view.due) teamDue.push(sql`WHEN ${list.id} THEN ${view.due}`);
            }
            if (teamParts.length > 0) {
                const dueSort = teamDue.length > 0 ? sql`(CASE ${records.listId} ${sql.join(teamDue, sql` `)} END) COLLATE "C"` : null;
                const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
                    tx
                        .select({ id: records.id, listId: records.listId, data: records.data })
                        .from(records)
                        .where(and(eq(records.tenantId, tenantId), isNull(records.deletedAt), or(...teamParts)))
                        .orderBy(...(dueSort ? [sql`${dueSort} ASC NULLS LAST`] : []), asc(records.id))
                        .limit(MAX_ITEMS + 1),
                );
                if (rows.length > MAX_ITEMS) truncated = true;
                const mine = new Set(assigned.map((a) => a.record_id));
                for (const r of rows.slice(0, MAX_ITEMS)) {
                    if (mine.has(r.id)) continue;
                    const view = schema.views.get(r.listId);
                    if (!view) continue;
                    const item = this.workItemFor(view, r.id, r.data);
                    const data = (r.data ?? {}) as Record<string, unknown>;
                    const hit = new Set<number>();
                    for (const f of view.teamFields) for (const t of teamIdsOf(data[`f${f.id}`])) if (myTeams.includes(t)) hit.add(t);
                    teamItems.push({ ...item, team_ids: [...hit] });
                }
                teamItems.sort(byDue);
            }
        }

        const reminderList = await this.listReminders(tenantId, actor, {}, schema);
        const checklistItems = await this.myChecklistItems(tenantId, actor, schema);
        if (checklistItems.length > MAX_ITEMS) truncated = true;
        const myComments = await this.myAssignedComments(tenantId, actor, schema);
        if (myComments.length > MAX_ITEMS) truncated = true;
        return {
            assigned,
            checklist_items: checklistItems.slice(0, MAX_ITEMS),
            comments: myComments.slice(0, MAX_ITEMS),
            teams: teamItems,
            following,
            reminders: reminderList,
            lists_with_assignee: withAssignee,
            truncated,
        };
    }

    /**
     * v0.1.507 (C11) — Los comentarios asignados a la persona y sin resolver,
     * de los registros que puede VER (el mismo alcance por lista que el resto
     * de «Mi trabajo»), los más viejos primero, en UNA consulta.
     */
    private async myAssignedComments(tenantId: number, actor: { userId: number; role: Role }, schema: WorkSchema): Promise<MyWorkComment[]> {
        const parts: SQL[] = [];
        for (const view of schema.views.values()) parts.push(view.scope ? and(eq(records.listId, view.list.id), view.scope)! : eq(records.listId, view.list.id));
        if (parts.length === 0) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    commentId: comments.id,
                    body: comments.body,
                    createdAt: comments.createdAt,
                    authorName: sql<string | null>`coalesce(nullif(trim(${users.name}), ''), ${users.email})`,
                    recordId: records.id,
                    listId: records.listId,
                    data: records.data,
                })
                .from(comments)
                .innerJoin(records, eq(records.id, comments.recordId))
                .leftJoin(users, eq(users.id, comments.userId))
                .where(
                    and(
                        eq(comments.tenantId, tenantId),
                        eq(comments.assignedTo, actor.userId),
                        isNull(comments.resolvedAt),
                        isNull(comments.deletedAt),
                        isNull(records.deletedAt),
                        or(...parts),
                    ),
                )
                .orderBy(asc(comments.id))
                .limit(MAX_ITEMS + 1),
        );
        const out: MyWorkComment[] = [];
        for (const r of rows) {
            const view = schema.views.get(r.listId);
            if (!view) continue;
            out.push({
                comment_id: r.commentId,
                excerpt: r.body.replace(/\s+/g, ' ').trim().slice(0, 200),
                author_name: r.authorName,
                created_at: r.createdAt.toISOString(),
                list_id: view.list.id,
                list_slug: view.list.slug,
                list_name: view.list.name,
                list_icon: view.list.icon ?? null,
                list_color: view.list.color ?? null,
                record_id: r.recordId,
                record_title: this.workItemFor(view, r.recordId, r.data).title,
            });
        }
        return out;
    }

    /**
     * A9 — Los ítems de checklist PENDIENTES asignados a la persona, de los
     * registros que puede VER (el mismo alcance por lista que el resto de «Mi
     * trabajo»; nada de la papelera), en UNA consulta, por fecha.
     */
    private async myChecklistItems(tenantId: number, actor: { userId: number; role: Role }, schema: WorkSchema): Promise<MyWorkChecklistItem[]> {
        const parts: SQL[] = [];
        for (const view of schema.views.values()) {
            // v0.1.475 — una lista con los checklists apagados no los trae.
            if (!readListFeatures(view.list.settings).checklists) continue;
            parts.push(view.scope ? and(eq(records.listId, view.list.id), view.scope)! : eq(records.listId, view.list.id));
        }
        if (parts.length === 0) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    itemId: recordChecklistItems.id,
                    checklistId: recordChecklistItems.checklistId,
                    checklistName: recordChecklists.name,
                    text: recordChecklistItems.text,
                    dueDate: recordChecklistItems.dueDate,
                    dueAt: recordChecklistItems.dueAt,
                    recordId: records.id,
                    listId: records.listId,
                    data: records.data,
                })
                .from(recordChecklistItems)
                .innerJoin(recordChecklists, eq(recordChecklists.id, recordChecklistItems.checklistId))
                .innerJoin(records, eq(records.id, recordChecklistItems.recordId))
                .where(
                    and(
                        eq(recordChecklistItems.tenantId, tenantId),
                        eq(recordChecklistItems.assigneeId, actor.userId),
                        sql`NOT ${recordChecklistItems.done}`,
                        isNull(records.deletedAt),
                        or(...parts),
                    ),
                )
                .orderBy(
                    sql`coalesce(${recordChecklistItems.dueAt}, ${recordChecklistItems.dueDate}::timestamptz) ASC NULLS LAST`,
                    asc(recordChecklistItems.id),
                )
                .limit(MAX_ITEMS + 1),
        );
        const out: MyWorkChecklistItem[] = [];
        for (const r of rows) {
            const view = schema.views.get(r.listId);
            if (!view) continue;
            out.push({
                item_id: r.itemId,
                checklist_id: r.checklistId,
                checklist_name: r.checklistName,
                text: r.text,
                due: r.dueAt ? r.dueAt.toISOString() : (r.dueDate ?? null),
                due_is_datetime: r.dueAt !== null,
                list_id: view.list.id,
                list_slug: view.list.slug,
                list_name: view.list.name,
                list_icon: view.list.icon ?? null,
                list_color: view.list.color ?? null,
                record_id: r.recordId,
                record_title: this.workItemFor(view, r.recordId, r.data).title,
            });
        }
        return out;
    }

    /**
     * Las listas y sus campos (dos consultas para toda la empresa) con lo que
     * la persona puede leer de cada una — el MISMO ACL que el listado de
     * registros: alcance por rol (`scopeWhere`) y campos ocultos.
     */
    private async workSchema(tenantId: number, actor: AclSubject): Promise<WorkSchema> {
        const lists = (await this.lists.list(tenantId)).slice(0, 500);
        const fieldsByList = await this.fields.listByTenantGrouped(tenantId);
        const views = new Map<number, WorkListView>();
        for (const list of lists) {
            try {
                const view = workListView(list, fieldsByList.get(list.id) ?? [], actor);
                if (view) views.set(list.id, view);
            } catch (err) {
                // Una lista con ajustes rotos no tumba «Mi trabajo» de las demás.
                this.logger.warn(`Mi trabajo: se omite la lista ${list.id}: ${String(err)}`);
            }
        }
        return { lists, fieldsByList, views };
    }

    /** Registros puntuales (por lista e id) que la persona puede ver, en UNA consulta. */
    private async readableByIds(
        tenantId: number,
        schema: WorkSchema,
        refs: ReadonlyArray<{ listId: number; recordId: number }>,
    ): Promise<Array<{ view: WorkListView; id: number; data: Record<string, unknown> }>> {
        const parts: SQL[] = [];
        for (const [listId, items] of groupBy(refs, (r) => r.listId)) {
            const view = schema.views.get(listId);
            if (!view) continue;
            const ids = [...new Set(items.map((i) => i.recordId))].slice(0, MAX_ITEMS);
            parts.push(and(eq(records.listId, listId), inArray(records.id, ids), view.scope)!);
        }
        if (parts.length === 0) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ id: records.id, listId: records.listId, data: records.data })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), isNull(records.deletedAt), or(...parts))),
        );
        const out: Array<{ view: WorkListView; id: number; data: Record<string, unknown> }> = [];
        for (const r of rows) {
            const view = schema.views.get(r.listId);
            if (view) out.push({ view, id: r.id, data: r.data as Record<string, unknown> });
        }
        return out;
    }

    /** Ítem de «Mi trabajo» con los datos que la persona puede ver (sin campos ocultos). */
    private workItemFor(view: WorkListView, recordId: number, raw: unknown): MyWorkItem {
        const data: Record<string, unknown> = {};
        for (const [k, v] of Object.entries((raw ?? {}) as Record<string, unknown>)) {
            if (!view.hiddenKeys.has(k)) data[k] = v;
        }
        return this.toWorkItem(view.list, view.fields, recordId, data);
    }

    private toWorkItem(list: List, fields: Field[], recordId: number, data: Record<string, unknown>): MyWorkItem {
        const titleId = resolveTitleFieldId(fields, list.settings as Record<string, unknown>);
        const due = pickDueField(fields);
        const status = pickStatusField(fields);
        const rawTitle = titleId !== null ? data[`f${titleId}`] : null;
        const statusVal = status ? data[`f${status.id}`] : null;
        const opt = status
            ? ((status.config as { options?: Array<{ value: string; label?: string; color?: string }> } | undefined)?.options ?? []).find(
                  (o) => o.value === statusVal,
              )
            : undefined;
        const dueVal = due ? data[`f${due.id}`] : null;
        return {
            list_id: list.id,
            list_slug: list.slug,
            list_name: list.name,
            list_icon: list.icon ?? null,
            list_color: list.color ?? null,
            record_id: recordId,
            title: typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle : fallbackWorkTitle(fields, data, recordId),
            due: typeof dueVal === 'string' && dueVal ? dueVal : null,
            due_label: due?.label ?? null,
            due_is_datetime: due?.type === 'datetime',
            status_label: opt ? opt.label || opt.value : null,
            status_color: opt?.color ?? null,
        };
    }

    // ─────────────────────────── Resumen diario ───────────────────────────

    /**
     * Corre cada hora: a cada persona con el resumen encendido le llega a SU
     * hora en la zona de la empresa, los días elegidos. Redis evita repetir el
     * mismo día (dos nodos, o un reinicio a mitad de la hora).
     * v0.1.433 — si a esa hora el servidor estaba caído o reiniciándose, sale
     * en la próxima vuelta del mismo día (hasta 6 horas después): antes sólo
     * se miraba la hora exacta y ese día no llegaba.
     */
    async digestTick(now: Date = new Date()): Promise<number> {
        // v0.1.393 — antes se abría una transacción por CADA empresa no
        // archivada cada hora (con 10.000 empresas, 10.000 transacciones para
        // encontrar a las pocas personas con el resumen encendido). Ahora UNA
        // consulta trae sólo a esas personas, de todas las empresas.
        const rows = await this.db
            .select({
                tenantId: memberships.tenantId,
                tenantName: tenants.name,
                userId: memberships.userId,
                role: memberships.role,
                customRoleId: memberships.customRoleId,
                settings: memberships.settings,
                email: users.email,
                disabledAt: users.disabledAt,
            })
            .from(memberships)
            .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(isNull(tenants.archivedAt), sql`${memberships.settings}->'notifications'->>'digest' = 'daily'`));
        const byTenant = new Map<number, { name: string; members: typeof rows }>();
        for (const r of rows) {
            if (r.role === 'client' || r.disabledAt) continue;
            const t = byTenant.get(r.tenantId) ?? { name: r.tenantName, members: [] };
            t.members.push(r);
            byTenant.set(r.tenantId, t);
        }
        let sent = 0;
        for (const [tenantId, t] of byTenant) {
            const tz = (await this.timeZones?.orUtc(tenantId).catch(() => FALLBACK_TIME_ZONE)) ?? FALLBACK_TIME_ZONE;
            const local = zonedNowNaive(tz, now);
            const hour = Number(local.slice(11, 13));
            const ymd = local.slice(0, 10);
            const weekday = new Date(`${ymd}T00:00:00Z`).getUTCDay();
            const dueNow = t.members.filter((m) => {
                const prefs = readNotificationPrefs((m.settings as Record<string, unknown> | null)?.notifications);
                return prefs.digest === 'daily' && digestHourDue(hour, prefs.digest_hour) && prefs.digest_days.includes(weekday);
            });
            if (dueNow.length === 0) continue;
            const teamsOf = this.teams
                ? await this.tenantDb.withTenant(tenantId, (tx) => this.teams!.teamIdsByUser(tx, tenantId, dueNow.map((m) => m.userId)))
                : new Map<number, number[]>();
            for (const m of dueNow) {
                const fresh = await this.redis.set(`digest:${tenantId}:${m.userId}:${ymd}`, '1', 'EX', 2 * 86_400, 'NX').catch(() => 'OK');
                if (fresh !== 'OK') continue;
                try {
                    const who = { userId: m.userId, role: m.role as Role, email: m.email, teamIds: teamsOf.get(m.userId) ?? [], customRoleId: m.customRoleId ?? null };
                    if (await this.sendDigest(tenantId, t.name, who, tz, now)) sent++;
                } catch (err) {
                    // Una persona con un problema no deja sin resumen al resto.
                    this.logger.error(`Resumen diario de ${m.userId} (empresa ${tenantId}): ${String(err)}`);
                }
            }
        }
        return sent;
    }

    async sendDigest(
        tenantId: number,
        company: string,
        who: { userId: number; role: Role; email: string; teamIds?: readonly number[]; customRoleId?: number | null },
        tz: string,
        now: Date,
    ): Promise<boolean> {
        const work = await this.myWork(tenantId, who);
        const today = zonedToday(tz, now);
        const weekEnd = addDaysYmd(today, 6);
        const localDue = (i: MyWorkItem): string | null => (i.due && i.due_is_datetime ? zonedToday(tz, new Date(i.due)) : i.due);
        const line = (i: MyWorkItem): DigestItem => ({ title: i.title, detail: [i.list_name, i.status_label].filter(Boolean).join(' · ') });
        // A9 — los ítems de checklist asignados también entran al resumen.
        const itemDue = (i: MyWorkChecklistItem): string | null => (i.due && i.due_is_datetime ? zonedToday(tz, new Date(i.due)) : i.due);
        const itemLine = (i: MyWorkChecklistItem): DigestItem => ({ title: i.text, detail: [i.record_title, i.list_name].filter(Boolean).join(' · ') });
        const overdue = [
            ...work.assigned.filter((i) => dueBucket(localDue(i), today, weekEnd) === 'overdue').map(line),
            ...work.checklist_items.filter((i) => dueBucket(itemDue(i), today, weekEnd) === 'overdue').map(itemLine),
        ].slice(0, 10);
        const dueToday = [
            ...work.assigned.filter((i) => dueBucket(localDue(i), today, weekEnd) === 'today').map(line),
            ...work.checklist_items.filter((i) => dueBucket(itemDue(i), today, weekEnd) === 'today').map(itemLine),
        ].slice(0, 10);
        const page = await this.list(tenantId, who.userId, { limit: 8, unread: true });
        if (overdue.length === 0 && dueToday.length === 0 && page.unread === 0) return false;
        const links = await this.links(tenantId, null);
        const content = digestEmail({
            company,
            dateLabel: new Date(`${today}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
            overdue,
            today: dueToday,
            unread: page.items.map((n) => ({ title: n.title, detail: n.body.slice(0, 120) })),
            unreadTotal: page.unread,
            link: `${links.base}/#/my-work`,
            settingsLink: links.settings,
        });
        await this.mail.enqueue({ tenantId, to: who.email, ...content });
        return true;
    }

    // ─────────────────────────── Helpers ───────────────────────────

    private async recordCtx(tenantId: number, listId: number, recordId: number): Promise<RecordCtx | null> {
        const list = await this.lists.get(tenantId, String(listId)).catch(() => null);
        if (!list) return null;
        const fields = await this.fields.listByListId(tenantId, listId);
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ data: records.data })
                .from(records)
                .where(and(eq(records.tenantId, tenantId), eq(records.listId, listId), eq(records.id, recordId), isNull(records.deletedAt)))
                .limit(1),
        );
        if (!row) return null;
        return ctxFrom(list, fields, recordId, (row.data ?? {}) as Record<string, unknown>);
    }

    /** Títulos de varios registros, con el ACL de la persona (una consulta para todas las listas). */
    private async titlesFor(
        tenantId: number,
        actor: AclSubject,
        refs: Array<{ listId: number; recordId: number }>,
        schema?: WorkSchema,
    ): Promise<Map<number, string>> {
        const out = new Map<number, string>();
        if (refs.length === 0) return out;
        const s = schema ?? (await this.workSchema(tenantId, actor));
        for (const { view, id, data } of await this.readableByIds(tenantId, s, refs)) {
            out.set(id, this.workItemFor(view, id, data).title);
        }
        return out;
    }

    private userValues(fields: Field[], before: Record<string, unknown>, after: Record<string, unknown>): number[] {
        const ids: number[] = [];
        for (const f of fields) {
            if (f.type !== 'user') continue;
            for (const v of [before[`f${f.id}`], after[`f${f.id}`]]) if (Number.isInteger(Number(v)) && Number(v) > 0) ids.push(Number(v));
        }
        return ids;
    }

    private async userName(id: number): Promise<string | null> {
        if (!id) return null;
        return (await this.userNames([id])).get(id) ?? null;
    }

    private async userNames(ids: number[]): Promise<Map<number, string>> {
        const unique = [...new Set(ids)].filter((i) => i > 0);
        if (unique.length === 0) return new Map();
        const rows = await this.db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, unique));
        return new Map(rows.map((r) => [r.id, r.name?.trim() || r.email]));
    }

    private async tenantName(tenantId: number): Promise<string> {
        const [row] = await this.db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
        return row?.name ?? 'tu empresa';
    }

    private async links(tenantId: number, listId: number | null): Promise<{ base: string; settings: string; listSlug: string | null }> {
        const base = ((await this.domains?.baseUrlFor(tenantId).catch(() => null)) ?? this.env.APP_BASE_URL).replace(/\/+$/, '');
        let listSlug: string | null = null;
        if (listId !== null) listSlug = (await this.lists.get(tenantId, String(listId)).catch(() => null))?.slug ?? null;
        return { base, settings: `${base}/#/settings?s=avisos`, listSlug };
    }
}

/**
 * v0.1.286 — una lista SIN campo de texto (p. ej. «Comisiones»: relación +
 * moneda) no tiene título: «Mi trabajo» mostraba «Registro #133». Ahora se
 * usa el primer dato legible del registro («Comisión: 777»); sólo si no hay
 * ninguno queda el número.
 */
export function fallbackWorkTitle(fields: readonly Field[], data: Record<string, unknown>, recordId: number): string {
    for (const f of fields) {
        const v = data[`f${f.id}`];
        if (v === null || v === undefined || v === '') continue;
        if (['text', 'long_text', 'email', 'url', 'phone'].includes(f.type) && typeof v === 'string' && v.trim() !== '') {
            return v.trim().slice(0, 120);
        }
        if (['number', 'currency', 'percent', 'rating', 'duration'].includes(f.type) && typeof v === 'number') {
            return `${f.label}: ${v}`;
        }
        if (f.type === 'select' && typeof v === 'string') {
            const opts = (f.config as { options?: Array<{ value: string; label?: string }> } | undefined)?.options ?? [];
            const opt = opts.find((o) => o.value === v);
            return `${f.label}: ${opt?.label || v}`;
        }
        if ((f.type === 'date' || f.type === 'datetime') && typeof v === 'string') {
            return `${f.label}: ${v.slice(0, 10)}`;
        }
    }
    return `Registro #${recordId}`;
}

/** Lo que «Mi trabajo» necesita saber de una lista, ya resuelto con el ACL de la persona. */
interface WorkListView {
    list: List;
    fields: Field[];
    /** Claves `f{id}` que la persona no ve (no viajan en el ítem). */
    hiddenKeys: Set<string>;
    /** Alcance de lectura del rol (undefined = todos los registros). */
    scope: SQL | undefined;
    /** «Asignado a mí» por algún campo persona VISIBLE (undefined = no hay). */
    mine: SQL | undefined;
    /** C1 — «De mis equipos» por algún campo «Equipo» VISIBLE (undefined = no hay o no tiene equipos). */
    teamMine: SQL | undefined;
    /** C1 — los campos «Equipo» visibles (para decir qué equipo lo tiene). */
    teamFields: Field[];
    /** Texto ordenable del vencimiento (campo visible), o null. */
    due: SQL | null;
    /** Excluye los estados terminados (campo de estado visible). */
    notDone: SQL | undefined;
}

interface WorkSchema {
    lists: List[];
    fieldsByList: Map<number, Field[]>;
    views: Map<number, WorkListView>;
}

/** null si la persona no puede leer ningún registro de la lista. */
function workListView(list: List, fields: Field[], actor: AclSubject): WorkListView | null {
    const settings = list.settings as Record<string, unknown>;
    const perms = effectivePermissions(settings, actor);
    if (perms.view === 'none') return null;
    const scope = scopeWhere(perms.view, actor, assignmentKeys(settings));
    const hiddenIds = withDependentComputed(
        fields,
        new Set(fields.filter((f) => perms.fields_hidden.includes(f.slug)).map((f) => f.id)),
    );
    const visible = (f: Field | null): f is Field => f !== null && !hiddenIds.has(f.id);

    // Un campo persona oculto no cuenta: si no, filtrar por él sería un oráculo
    // (y antes, con todos ocultos, el filtro se descartaba y salía TODA la lista).
    const userFields = fields.filter((f) => f.type === 'user' && !hiddenIds.has(f.id));
    const mine =
        userFields.length === 0
            ? undefined
            : compileFilterTree(
                  new Map(userFields.map((f): [number, FilterableField] => [f.id, { id: f.id, type: f.type }])),
                  {
                      type: 'group',
                      logic: 'or',
                      children: userFields.map((f) => ({ type: 'condition' as const, field_id: f.id, op: 'eq' as const, value: actor.userId })),
                  },
                  new Date(),
              );

    // C1 — lo de mis equipos, por los campos «Equipo» visibles.
    const teamFields = fields.filter((f) => f.type === 'team' && !hiddenIds.has(f.id));
    const myTeams = actor.teamIds ?? [];
    const teamMine =
        teamFields.length === 0 || myTeams.length === 0
            ? undefined
            : compileFilterTree(
                  new Map(teamFields.map((f): [number, FilterableField] => [f.id, { id: f.id, type: f.type }])),
                  {
                      type: 'group',
                      logic: 'or',
                      children: teamFields.map((f) => ({ type: 'condition' as const, field_id: f.id, op: 'in' as const, value: [...myTeams] })),
                  },
                  new Date(),
              );

    const dueField = pickDueField(fields);
    const due = visible(dueField)
        ? sql`(CASE WHEN jsonb_typeof(${records.data} -> ${jsonbKeyForField(dueField.id)}) = 'string' THEN NULLIF(${records.data} ->> ${jsonbKeyForField(dueField.id)}, '') END)`
        : null;

    const status = pickStatusField(fields);
    let notDone: SQL | undefined;
    if (visible(status)) {
        // v0.1.502 (A17) — el grupo de cada opción (hecho o cerrado); sin grupo, su etiqueta.
        const doneValues = finishedStatusValues(status);
        if (doneValues.length > 0) {
            const val = sql`(${records.data} ->> ${jsonbKeyForField(status.id)})`;
            notDone = sql`(${val} IS NULL OR ${val} NOT IN (${sql.join(doneValues.map((v) => sql`${v}`), sql`, `)}))`;
        }
    }
    return {
        list,
        fields,
        hiddenKeys: new Set([...hiddenIds].map((id) => jsonbKeyForField(id))),
        scope,
        mine,
        teamMine,
        teamFields,
        due,
        notDone,
    };
}

function ctxFrom(list: List, fields: Field[], recordId: number, data: Record<string, unknown>): RecordCtx {
    const titleId = resolveTitleFieldId(fields, list.settings as Record<string, unknown>);
    const raw = titleId !== null ? data[`f${titleId}`] : null;
    return { list, fields, data, title: typeof raw === 'string' && raw.trim() ? raw.trim() : `Registro #${recordId}` };
}

function groupBy<T, K>(items: readonly T[], key: (t: T) => K): Map<K, T[]> {
    const out = new Map<K, T[]>();
    for (const i of items) {
        const k = key(i);
        const arr = out.get(k);
        if (arr) arr.push(i);
        else out.set(k, [i]);
    }
    return out;
}

function byDue(a: MyWorkItem, b: MyWorkItem): number {
    if (a.due === b.due) return a.record_id - b.record_id;
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return a.due < b.due ? -1 : 1;
}

/** «El cliente Ana» / «El cliente»: quien escribió o cambió algo desde su portal. */
function clientLabel(name: string | null | undefined): string {
    const n = (name ?? '').trim();
    return n === '' ? 'El cliente' : `El cliente ${n}`;
}
