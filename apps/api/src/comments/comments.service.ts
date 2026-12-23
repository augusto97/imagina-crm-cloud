import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { automationCommentAuthor, parseTeamHandles, readAutomationCommentMark, teamHandle } from '@imagina-base/shared';
import type {
    CommentDto,
    CommentKind,
    CommentNotNotified,
    CommentReactionEmoji,
    CommentReactionSummary,
    CreateCommentInput,
    MentionAccess,
    Role,
    UpdateCommentInput,
} from '@imagina-base/shared';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { memberships, mentions, recordFollows, records, users } from '../db/schema';
import { RealtimeService } from '../realtime/realtime.service';
import { ListsService } from '../lists/lists.service';
import { RecordsService, type Actor } from '../records/records.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { CommentsRepository, type CommentRow } from './comments.repository';
import { NotifyHub } from '../notifications/notify-hub';
import { TeamsService } from '../teams/teams.service';
import { canCommentOn, sharesInList } from '../lists/list-acl';
import { loadGuestShares } from '../guests/guest-shares';
import { commentVisibility, type CommentViewer } from './comment-visibility';

/** Tope de personas que mira `mentionAccess` (una empresa, no un directorio sin fin). */
const MAX_REACH_PEOPLE = 2000;

@Injectable()
export class CommentsService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly repo: CommentsRepository,
        private readonly lists: ListsService,
        private readonly records: RecordsService,
        private readonly realtime: RealtimeService,
        // v0.1.276 — avisos (mención y comentario en un registro que se sigue).
        @Optional() private readonly notify?: NotifyHub,
        // C1 — @equipo en los comentarios.
        @Optional() private readonly teams?: TeamsService,
    ) {}

    async list(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
    ): Promise<CommentDto[]> {
        await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId);
        return this.tenantDb.withTenant(tenantId, (tx) => this.listInTx(tx, tenantId, recordId, actor));
    }

    /**
     * Comentarios de un registro YA autorizado (el llamador verificó que la
     * persona lo ve). Lo usa el bundle de la ficha para no repetir el chequeo.
     * `viewer` es obligatorio a propósito: a un invitado no le llega nada interno.
     */
    async listInTx(tx: Tx, tenantId: number, recordId: number, viewer: CommentViewer, limit?: number): Promise<CommentDto[]> {
        const rows = await this.repo.listByRecordWithAuthor(tx, tenantId, recordId, viewer, limit);
        const clients = await this.clientAuthors(tx, tenantId, rows);
        // v0.1.291 — las reacciones de toda la tanda en una query.
        const reactions = await this.repo.reactionsFor(
            tx,
            tenantId,
            rows.filter((r) => r.deletedAt === null).map((r) => r.id),
        );
        const out = rows.map((r) => toComment(r, r.userName, clients.get(r.userId), reactions.get(r.id)));
        // A quién le toca un comentario es reparto interno del equipo.
        return viewer.role === 'guest' ? out.map((c) => ({ ...c, assigned_to: null, resolved_at: null, resolved_by: null })) : out;
    }

    /**
     * Autores de los comentarios que son CLIENTES del portal (no miembros del
     * equipo): el equipo los ve marcados y con su nombre (el directorio de
     * miembros no los tiene).
     */
    private async clientAuthors(tx: Tx, tenantId: number, rows: CommentRow[]): Promise<Map<number, string>> {
        const ids = [...new Set(rows.filter((r) => r.visibility === 'client').map((r) => r.userId))];
        if (ids.length === 0) return new Map();
        const found = await tx
            .select({ id: users.id, name: users.name, email: users.email })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'client'), inArray(memberships.userId, ids)));
        return new Map(found.map((u) => [u.id, (u.name || u.email || '').trim()]));
    }

    async create(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
        input: CreateCommentInput,
    ): Promise<CommentDto> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId, { comment: true });

        let mentioned: number[] = [];
        let leftOut: number[] = [];
        let mentionedTeams: Array<{ teamId: number; name: string; userIds: number[] }> = [];
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            // v0.1.291 — hilos de UN nivel: responder a una respuesta cuelga
            // del mismo raíz, y la respuesta HEREDA la visibilidad del raíz
            // (una respuesta a algo interno jamás llega al portal).
            let root: CommentRow | null = null;
            if (input.parent_id !== undefined) {
                root = await this.threadRoot(tx, tenantId, recordId, input.parent_id, actor);
            }
            const row = await this.repo.insert(tx, {
                tenantId,
                listId,
                recordId,
                userId: actor.userId,
                body: input.body,
                kind: input.kind,
                parentId: root?.id ?? null,
                metadata: input.metadata ?? {},
                // C3 — un invitado no escribe para el portal del cliente:
                // v0.1.525 — su comentario es su conversación con el equipo.
                visibility: actor.role === 'guest' ? 'guest' : root ? commentVisibility(root.visibility) : (input.visibility ?? 'internal'),
            });
            // Menciones @login: se extraen y persisten en el mismo tx.
            const named = await this.storeMentions(tx, tenantId, row);
            mentioned = named.reached;
            leftOut = named.leftOut;
            // C1 — @equipo: la manija del nombre (`@ventas-norte`) → sus personas.
            mentionedTeams = await this.teamMentions(tx, tenantId, row.body);
            // Comentar te suscribe al registro (ADR-S40) — en el MISMO tx, no
            // después: el aviso de `NotifyHub` corre en segundo plano y el
            // botón «Seguir» de la ficha releía el estado antes de que llegara
            // (v0.1.286). El hub lo repite y no pasa nada (conflict → nada).
            if (actor.role !== 'client') {
                await tx
                    .insert(recordFollows)
                    .values({ tenantId, userId: actor.userId, listId, recordId })
                    .onConflictDoNothing();
            }
            return { row, name: await this.repo.authorNameOf(tx, actor.userId) };
        });
        this.realtime.records(tenantId, listId); // el drawer del record re-fetchea
        // `visibility: client` → además del aviso al equipo, el portal le manda
        // un correo al cliente del registro (si no lo apagó).
        this.notify?.emit({
            type: 'comment',
            tenantId,
            listId,
            recordId,
            actorId: actor.userId,
            body: row.row.body,
            mentioned,
            ...(mentionedTeams.length > 0 ? { mentionedTeams } : {}),
            commentId: row.row.id,
            visibility: commentVisibility(row.row.visibility),
            ...(row.row.parentId !== null ? { parentId: row.row.parentId } : {}),
            source: 'app',
            ...(input.metadata && typeof input.metadata === 'object' && 'agent' in input.metadata ? { fromAgent: true } : {}),
        });
        const dto = toComment(row.row, row.name);
        // v0.1.525 — antes la mención a quien no puede ver el registro se perdía
        // sin que nadie se enterara. Se le dice sólo a quien escribió, si es del
        // equipo (un invitado no conoce el directorio ni sus permisos).
        if (actor.role === 'guest' || actor.role === 'client') return dto;
        const missed = await this.notNotified(tenantId, listId, recordId, row.row.id, actor.userId, [...mentioned, ...leftOut], mentionedTeams);
        return missed.length > 0 ? { ...dto, not_notified: missed } : dto;
    }

    /**
     * De los mencionados, a quiénes no les llega el aviso porque no pueden ver el
     * registro: el mismo criterio con el que `NotificationsService` elige a quién
     * avisar (acceso por rol, rol propio, equipos y lo compartido a un invitado).
     */
    private async notNotified(
        tenantId: number,
        listId: number,
        recordId: number,
        commentId: number,
        authorId: number,
        mentioned: readonly number[],
        teams: ReadonlyArray<{ name: string; userIds: number[] }>,
    ): Promise<CommentNotNotified[]> {
        const ids = [...new Set([...mentioned, ...teams.flatMap((t) => t.userIds)])].filter((id) => id !== authorId);
        if (ids.length === 0) return [];
        const { people, viewers } = await this.reach(tenantId, listId, recordId, ids);
        const out: CommentNotNotified[] = [];
        for (const p of people) {
            if (!mentioned.includes(p.userId)) continue;
            const name = p.name?.trim() || p.email;
            if (!viewers.has(p.userId)) {
                out.push({ name, kind: 'user', missing: 1, total: 1 });
            } else if (
                // Ve el registro, pero este comentario es sólo del equipo.
                p.role === 'guest' &&
                !(await this.tenantDb.withTenant(tenantId, (tx) => this.repo.isVisibleTo(tx, tenantId, commentId, { userId: p.userId, role: 'guest' })))
            ) {
                out.push({ name, kind: 'guest', missing: 1, total: 1 });
            }
        }
        for (const t of teams) {
            const members = t.userIds.filter((id) => id !== authorId);
            const missing = members.filter((id) => !viewers.has(id)).length;
            if (missing > 0) out.push({ name: t.name, kind: 'team', missing, total: members.length });
        }
        return out;
    }

    /** Estas personas (`null` = toda la empresa) y cuáles pueden ver el registro. */
    private async reach(tenantId: number, listId: number, recordId: number, only: readonly number[] | null) {
        const { people, teamsOf, shares } = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const people = await tx
                .select({
                    userId: memberships.userId,
                    role: memberships.role,
                    customRoleId: memberships.customRoleId,
                    name: users.name,
                    email: users.email,
                    disabledAt: users.disabledAt,
                })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .where(and(eq(memberships.tenantId, tenantId), only ? inArray(memberships.userId, [...only]) : ne(memberships.role, 'client')))
                .limit(only ? only.length : MAX_REACH_PEOPLE);
            const ids = people.map((p) => p.userId);
            return {
                people,
                teamsOf: this.teams ? await this.teams.teamIdsByUser(tx, tenantId, ids) : new Map<number, number[]>(),
                shares: await loadGuestShares(tx, tenantId, people.filter((p) => p.role === 'guest').map((p) => p.userId), recordId),
            };
        });
        const viewers = await this.records.viewersOf(
            tenantId,
            listId,
            recordId,
            people
                .filter((p) => p.role !== 'client' && !p.disabledAt)
                .map((p) => {
                    const own = p.role === 'guest' ? shares.get(p.userId) : undefined;
                    return {
                        userId: p.userId,
                        role: p.role as Role,
                        teamIds: teamsOf.get(p.userId) ?? [],
                        customRoleId: p.customRoleId ?? null,
                        ...(own ? { shares: own } : {}),
                    };
                }),
        );
        return { people, viewers };
    }

    /**
     * ADR-S128 — A quién no le llegaría una mención en este registro: las
     * sugerencias de «@» lo dicen ANTES de elegir. Un pedido por ficha, para
     * toda la empresa. La ruta no la alcanza una persona invitada.
     */
    async mentionAccess(tenantId: number, actor: Actor, listIdOrSlug: string, recordId: number): Promise<MentionAccess> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId);
        const { people, viewers } = await this.reach(tenantId, listId, recordId, null);
        const teams = this.teams;
        const members = teams
            ? await this.tenantDb.withTenant(tenantId, async (tx) => teams.membersOf(tx, tenantId, [...(await teams.infos(tx, tenantId)).keys()]))
            : new Map<number, number[]>();
        return {
            blocked_user_ids: people.filter((p) => !viewers.has(p.userId) && p.userId !== actor.userId).map((p) => p.userId),
            guest_ids: people.filter((p) => p.role === 'guest').map((p) => p.userId),
            teams: [...members].flatMap(([id, all]) => {
                const others = all.filter((u) => u !== actor.userId);
                const missing = others.filter((u) => !viewers.has(u)).length;
                return missing > 0 ? [{ id, missing, total: others.length }] : [];
            }),
        };
    }

    /**
     * v0.1.466 — La acción «Agregar un comentario» de una automatización. El
     * comentario no tiene persona detrás: `user_id` = 0 (la convención de
     * «Sistema») y la marca `metadata.automation = {id, name}`, que sólo
     * escribe el servidor (una persona no la puede fabricar ni quitar). Las
     * @menciones y los @equipos avisan igual que en un comentario normal (el
     * aviso filtra por el ACL del registro); nadie queda «siguiendo» el
     * registro por él y NUNCA dispara «Cuando se agrega un comentario»
     * (`fromAutomation` en el hub: evita bucles). Visible para el cliente,
     * sigue el camino de siempre (el portal le manda el correo).
     *
     * El llamador (el motor) ya verificó que el registro existe; aquí se
     * vuelve a mirar dentro de la transacción (la lista y el registro vivos).
     */
    async createFromAutomation(
        tenantId: number,
        input: {
            listId: number;
            recordId: number;
            body: string;
            visibility: 'internal' | 'client';
            automation: { id: number; name: string };
        },
    ): Promise<CommentDto> {
        let mentioned: number[] = [];
        let mentionedTeams: Array<{ teamId: number; name: string; userIds: number[] }> = [];
        const mark = { id: input.automation.id, name: input.automation.name.slice(0, 200) };
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [live] = await tx
                .select({ id: records.id })
                .from(records)
                .where(
                    and(
                        eq(records.tenantId, tenantId),
                        eq(records.listId, input.listId),
                        eq(records.id, input.recordId),
                        isNull(records.deletedAt),
                    ),
                )
                .limit(1);
            if (!live) {
                throw new NotFoundException({ code: 'record_not_found', message: 'El registro ya no existe.', data: { status: 404 } });
            }
            const row = await this.repo.insert(tx, {
                tenantId,
                listId: input.listId,
                recordId: input.recordId,
                userId: 0,
                body: input.body,
                kind: 'note',
                parentId: null,
                metadata: { automation: mark },
                visibility: input.visibility,
            });
            mentioned = (await this.storeMentions(tx, tenantId, row)).reached;
            mentionedTeams = await this.teamMentions(tx, tenantId, row.body);
            return row;
        });
        this.realtime.records(tenantId, input.listId);
        this.notify?.emit({
            type: 'comment',
            tenantId,
            listId: input.listId,
            recordId: input.recordId,
            actorId: 0,
            body: row.body,
            mentioned,
            ...(mentionedTeams.length > 0 ? { mentionedTeams } : {}),
            commentId: row.id,
            visibility: commentVisibility(row.visibility),
            source: 'app',
            fromAutomation: mark,
        });
        return toComment(row, null);
    }

    /**
     * El raíz del hilo al que se responde. Si el padre ya es una respuesta, el
     * raíz es SU padre (un solo nivel). Tiene que ser de este registro; un raíz
     * eliminado sólo acepta respuestas mientras su hilo siga vivo.
     */
    private async threadRoot(tx: Tx, tenantId: number, recordId: number, parentId: number, viewer: CommentViewer): Promise<CommentRow> {
        const invalid = (): BadRequestException =>
            new BadRequestException({
                code: 'invalid_parent',
                message: 'No se puede responder a ese comentario: no es de este registro o se eliminó.',
                data: { status: 400, errors: { parent_id: 'Inválido' } },
            });
        const parent = await this.repo.findAnyById(tx, tenantId, parentId);
        if (!parent || parent.recordId !== recordId) throw invalid();
        // Se responde a una respuesta (aunque se haya borrado) → cuelga del
        // mismo raíz: los hilos son de un solo nivel.
        const root = parent.parentId === null ? parent : await this.repo.findAnyById(tx, tenantId, parent.parentId);
        if (!root || root.recordId !== recordId) throw invalid();
        // Un raíz borrado sigue aceptando respuestas SÓLO si su hilo está vivo
        // (se ve como «Comentario eliminado» con sus respuestas debajo).
        if (root.deletedAt !== null && !(await this.repo.hasLiveReplies(tx, tenantId, root.id))) throw invalid();
        // Un invitado no responde a lo que no ve (ni confirma que existe).
        if (!(await this.repo.isVisibleTo(tx, tenantId, root.id, viewer))) throw invalid();
        return root;
    }

    /**
     * v0.1.291 — Pone o quita una reacción (toggle) y devuelve las del
     * comentario. Quien puede comentar puede reaccionar; un comentario
     * eliminado no recibe reacciones.
     */
    async toggleReaction(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
        id: number,
        emoji: CommentReactionEmoji,
    ): Promise<{ reactions: CommentReactionSummary[] }> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId, { comment: true });
        const reactions = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.recordId !== recordId || !(await this.repo.isVisibleTo(tx, tenantId, id, actor))) throw commentNotFound(id);
            await this.repo.toggleReaction(tx, tenantId, id, actor.userId, emoji);
            return (await this.repo.reactionsFor(tx, tenantId, [id])).get(id) ?? [];
        });
        this.realtime.records(tenantId, listId);
        return { reactions };
    }

    async update(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
        id: number,
        patch: UpdateCommentInput,
    ): Promise<CommentDto> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId, { comment: true });
        // ADR-S128 — a quién se SUMÓ al editar (antes una mención agregada al
        // corregir un comentario no le llegaba a nadie, y nadie lo sabía).
        let fresh: number[] = [];
        let named: number[] = [];
        let freshTeams: Array<{ teamId: number; name: string; userIds: number[] }> = [];
        const row = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.recordId !== recordId || !(await this.repo.isVisibleTo(tx, tenantId, id, actor))) throw commentNotFound(id);
            // Sólo el autor edita su comentario (o quien puede editar records).
            if (current.userId !== actor.userId) {
                throw new ForbiddenException('Sólo el autor puede editar el comentario');
            }
            const changes: Partial<typeof import('../db/schema').comments.$inferInsert> = {};
            if (patch.body !== undefined) changes.body = patch.body;
            // Las marcas del servidor (correo de la mesa de ayuda, agente de IA) no las
            // pone ni las quita quien edita: se conservan las que el comentario ya tenía.
            if (patch.metadata !== undefined) {
                changes.metadata = { ...stripReservedCommentMetadata(patch.metadata), ...reservedCommentMetadata(current.metadata) };
            }
            if (patch.visibility !== undefined && actor.role === 'guest' && patch.visibility !== 'guest') {
                // C3 — un invitado no escribe para el portal del cliente.
                throw new ForbiddenException({
                    code: 'guest_cannot_publish',
                    message: 'Como invitado no puedes cambiar quién ve un comentario',
                    data: { status: 403 },
                });
            }
            if (patch.visibility !== undefined) {
                // v0.1.291 — una respuesta no tiene visibilidad propia: es la
                // del comentario original.
                if (current.parentId !== null) {
                    throw new BadRequestException({
                        code: 'reply_visibility',
                        message: 'Una respuesta se ve igual que el comentario al que responde: cambia la visibilidad de ese comentario.',
                        data: { status: 400 },
                    });
                }
                changes.visibility = patch.visibility;
            }
            const updated = await this.repo.update(tx, tenantId, id, changes);
            if (!updated) throw commentNotFound(id);
            if (patch.visibility !== undefined) {
                await this.repo.setRepliesVisibility(tx, tenantId, id, patch.visibility);
            }
            if (updated.body !== current.body || updated.visibility !== current.visibility) {
                const all = await this.storeMentions(tx, tenantId, updated);
                fresh = all.added;
                // Se dice sólo de quien no estaba nombrado en el texto anterior.
                const before = new Set(await this.namedIn(tx, tenantId, current.body));
                named = [...all.reached, ...all.leftOut].filter((u) => !before.has(u));
                const had = new Set((await this.teamMentions(tx, tenantId, current.body)).map((t) => t.teamId));
                freshTeams = (await this.teamMentions(tx, tenantId, updated.body)).filter((t) => !had.has(t.teamId));
            }
            const reactions = (await this.repo.reactionsFor(tx, tenantId, [id])).get(id);
            return { row: updated, name: await this.repo.authorNameOf(tx, updated.userId), reactions };
        });
        this.realtime.records(tenantId, listId);
        // Otro tipo de aviso que el de publicar: editar no cuenta como un
        // comentario nuevo (ni a quien sigue el registro, ni a las
        // automatizaciones, ni al portal). Sólo a quien se sumó.
        if (fresh.length > 0 || freshTeams.length > 0) {
            this.notify?.emit({
                type: 'comment_mention',
                tenantId,
                listId,
                recordId,
                actorId: actor.userId,
                body: row.row.body,
                mentioned: fresh,
                mentionedTeams: freshTeams,
                commentId: id,
            });
        }
        const dto = toComment(row.row, row.name, undefined, row.reactions);
        if (actor.role === 'guest' || actor.role === 'client') return dto;
        const missed = await this.notNotified(tenantId, listId, recordId, id, actor.userId, named, freshTeams);
        return missed.length > 0 ? { ...dto, not_notified: missed } : dto;
    }

    /**
     * v0.1.507 (C11) — «Asignar a…»: el comentario queda a cargo de una
     * persona del equipo (no un cliente ni un invitado) hasta que se resuelve;
     * le llega un aviso y lo ve en «Mi trabajo». `null` quita la asignación.
     * Reasignar lo reabre. Quien puede comentar el registro puede asignar.
     */
    async assign(tenantId: number, actor: Actor, listIdOrSlug: string, recordId: number, id: number, userId: number | null): Promise<CommentDto> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId, { comment: true });
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.recordId !== recordId || current.deletedAt !== null) throw commentNotFound(id);
            if (userId !== null) {
                const [m] = await tx
                    .select({ role: memberships.role, disabledAt: users.disabledAt })
                    .from(memberships)
                    .innerJoin(users, eq(users.id, memberships.userId))
                    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                    .limit(1);
                if (!m || m.disabledAt !== null || m.role === 'client' || m.role === 'guest') {
                    throw new BadRequestException({
                        code: 'invalid_assignee',
                        message: 'Sólo se le puede asignar a una persona del equipo',
                        data: { status: 400 },
                    });
                }
            }
            const changed = (current.assignedTo ?? null) !== userId;
            const updated = await this.repo.update(tx, tenantId, id, {
                assignedTo: userId,
                // Asignar (o reasignar) lo deja pendiente otra vez.
                ...(changed ? { resolvedAt: null, resolvedBy: null } : {}),
            });
            if (!updated) throw commentNotFound(id);
            const reactions = (await this.repo.reactionsFor(tx, tenantId, [id])).get(id);
            return { row: updated, name: await this.repo.authorNameOf(tx, updated.userId), reactions, changed };
        });
        this.realtime.records(tenantId, listId);
        if (out.changed && userId !== null && userId !== actor.userId) {
            this.notify?.emit({ type: 'comment_assigned', tenantId, listId, recordId, actorId: actor.userId, assigneeId: userId, body: out.row.body });
        }
        return toComment(out.row, out.name, undefined, out.reactions);
    }

    /** v0.1.507 (C11) — «Resolver» (o «Reabrir») un comentario. */
    async resolve(tenantId: number, actor: Actor, listIdOrSlug: string, recordId: number, id: number, resolved: boolean): Promise<CommentDto> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId, { comment: true });
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.recordId !== recordId || current.deletedAt !== null) throw commentNotFound(id);
            const updated = await this.repo.update(
                tx,
                tenantId,
                id,
                resolved ? { resolvedAt: current.resolvedAt ?? new Date(), resolvedBy: current.resolvedBy ?? actor.userId } : { resolvedAt: null, resolvedBy: null },
            );
            if (!updated) throw commentNotFound(id);
            const reactions = (await this.repo.reactionsFor(tx, tenantId, [id])).get(id);
            return { row: updated, name: await this.repo.authorNameOf(tx, updated.userId), reactions };
        });
        this.realtime.records(tenantId, listId);
        return toComment(out.row, out.name, undefined, out.reactions);
    }

    /**
     * Borrar es suave (`deleted_at`). v0.1.291 — si el comentario es un RAÍZ
     * con respuestas vivas, el listado lo sigue mostrando como «Comentario
     * eliminado» (sin texto ni reacciones): borrar lo que otros respondieron
     * no le corresponde a quien escribió el primer mensaje, y el hilo sin su
     * cabeza no se entendería. Cuando se borra la última respuesta, el raíz
     * desaparece solo.
     */
    async remove(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
        id: number,
    ): Promise<void> {
        const listId = await this.resolveRecord(tenantId, actor, listIdOrSlug, recordId);
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            const current = await this.repo.findById(tx, tenantId, id);
            if (!current || current.recordId !== recordId) throw commentNotFound(id);
            if (current.userId !== actor.userId) {
                // v0.1.466 — el comentario de una automatización no tiene autor
                // que lo borre: lo borra un administrador o quien puede editar
                // el registro (nunca un invitado ni el cliente del portal).
                const byAutomation = current.userId <= 0 && readAutomationCommentMark(current.metadata) !== null;
                if (!byAutomation || !(await this.canRemoveAutomationComment(tenantId, actor, listId, recordId))) {
                    throw new ForbiddenException(
                        byAutomation
                            ? 'Un comentario de una automatización lo borra un administrador o quien puede editar el registro'
                            : 'Sólo el autor puede eliminar el comentario',
                    );
                }
            }
            await this.repo.softDelete(tx, tenantId, id);
        });
        this.realtime.records(tenantId, listId);
    }

    /** v0.1.466 — ¿Puede esta persona borrar un comentario de una automatización? */
    private async canRemoveAutomationComment(tenantId: number, actor: Actor, listId: number, recordId: number): Promise<boolean> {
        if (actor.role === 'admin') return true;
        if (actor.role === 'guest' || actor.role === 'client') return false;
        const editors = await this.records.editorsOf(tenantId, listId, recordId, [actor], () => ({}));
        return editors.has(actor.userId);
    }

    /** Las personas de la empresa nombradas con `@correo` en un texto. */
    private async membersNamed(tx: Tx, tenantId: number, body: string): Promise<Array<{ userId: number; role: string }>> {
        const tokens = Array.from(body.matchAll(/@([\w.+-]+@[\w.-]+\.\w+)/g), (m) => m[1]!.toLowerCase());
        const unique = Array.from(new Set(tokens));
        if (unique.length === 0) return [];
        return tx
            .select({ userId: memberships.userId, role: memberships.role })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(eq(memberships.tenantId, tenantId), inArray(sql`lower(${users.email})`, unique)));
    }

    private async namedIn(tx: Tx, tenantId: number, body: string): Promise<number[]> {
        return (await this.membersNamed(tx, tenantId, body)).map((m) => m.userId);
    }

    /**
     * Extrae los tokens `@login` del body, los matchea contra los emails de
     * los MIEMBROS del workspace (case-insensitive; jamás usuarios ajenos) y
     * deja una mención por usuario (sin auto-mención, dedupe). El aviso
     * sale por el hub, que sí mira si la persona puede ver el registro.
     *
     * Al EDITAR se vuelve a llamar: quien ya tenía la suya no se repite (sólo
     * se le actualiza el pedazo de texto), a quien se quitó del texto se le
     * quita, y `added` son los que se suman (a ésos se les avisa).
     */
    private async storeMentions(tx: Tx, tenantId: number, row: CommentRow): Promise<{ reached: number[]; leftOut: number[]; added: number[] }> {
        const reached: number[] = [];
        const leftOut: number[] = [];
        for (const m of await this.membersNamed(tx, tenantId, row.body)) {
            if (m.userId === row.userId) continue;
            // v0.1.525 — nombrar a un invitado en un comentario que no ve no se
            // lo cuenta (la mención guarda un pedazo del texto).
            const sees = m.role !== 'guest' || (await this.repo.isVisibleTo(tx, tenantId, row.id, { userId: m.userId, role: 'guest' }));
            (sees ? reached : leftOut).push(m.userId);
        }
        // v0.1.466 — una automatización no tiene cuenta (la mención guarda el
        // autor como cuenta): el aviso sale igual por el hub, sin fila aquí.
        if (row.userId <= 0) return { reached, leftOut, added: reached };
        const mine = and(eq(mentions.tenantId, tenantId), eq(mentions.commentId, row.id));
        const had = new Set((await tx.select({ userId: mentions.mentionedUserId }).from(mentions).where(mine)).map((m) => m.userId));
        const gone = [...had].filter((u) => !reached.includes(u));
        const added = reached.filter((u) => !had.has(u));
        const snippet = row.body.slice(0, 180);
        if (gone.length > 0) await tx.delete(mentions).where(and(mine, inArray(mentions.mentionedUserId, gone)));
        if (had.size > gone.length) await tx.update(mentions).set({ snippet }).where(mine);
        if (added.length > 0) {
            await tx.insert(mentions).values(
                added.map((userId) => ({
                    tenantId,
                    commentId: row.id,
                    listId: row.listId,
                    recordId: row.recordId,
                    mentionedUserId: userId,
                    authorUserId: row.userId,
                    snippet,
                })),
            );
        }
        return { reached, leftOut, added };
    }

    /**
     * C1 — Equipos mencionados con su manija (`@ventas-norte`). Una manija que
     * coincide con dos equipos (nombres que dan lo mismo sin acentos) no se
     * resuelve. Devuelve las personas de cada uno; el aviso filtra después por
     * el ACL del registro y saca a quien escribió.
     */
    private async teamMentions(
        tx: Tx,
        tenantId: number,
        body: string,
    ): Promise<Array<{ teamId: number; name: string; userIds: number[] }>> {
        if (!this.teams) return [];
        const handles = parseTeamHandles(body);
        if (handles.length === 0) return [];
        const all = await this.teams.infos(tx, tenantId);
        const byHandle = new Map<string, number[]>();
        for (const t of all.values()) {
            const h = teamHandle(t.name);
            byHandle.set(h, [...(byHandle.get(h) ?? []), t.id]);
        }
        const hit = handles
            .map((h) => byHandle.get(h) ?? [])
            .filter((ids) => ids.length === 1)
            .map((ids) => ids[0]!);
        if (hit.length === 0) return [];
        const members = await this.teams.membersOf(tx, tenantId, hit);
        return hit.map((id) => ({ teamId: id, name: all.get(id)!.name, userIds: members.get(id) ?? [] }));
    }

    /** Resuelve la lista y verifica que el record exista/sea visible al actor. */
    private async resolveRecord(
        tenantId: number,
        actor: Actor,
        listIdOrSlug: string,
        recordId: number,
        opts: { comment?: boolean } = {},
    ): Promise<number> {
        const list = await this.lists.get(tenantId, listIdOrSlug);
        // Reusa la lógica de visibilidad de records (404 si no lo puede ver).
        const record = await this.records.get(tenantId, actor, listIdOrSlug, recordId);
        // C3 — un invitado comenta sólo con nivel «comentar» o «editar».
        if (
            opts.comment &&
            !canCommentOn(list.settings, sharesInList(actor, list.id), { id: record.id, createdBy: record.created_by ?? 0, data: {} })
        ) {
            throw new ForbiddenException({
                code: 'guest_cannot_comment',
                message: 'Tu acceso a este registro es sólo para ver',
                data: { status: 403 },
            });
        }
        return list.id;
    }
}

function toComment(
    row: CommentRow,
    userName: string | null,
    clientName?: string,
    reactions?: CommentReactionSummary[],
): CommentDto {
    const deleted = row.deletedAt !== null;
    // D2 — un correo del cliente que entró por la mesa de ayuda: lo escribió
    // él (no un miembro del equipo); el nombre sale del remitente.
    const mail = (row.metadata as { email?: { direction?: unknown; from?: unknown; from_name?: unknown } } | null)?.email;
    if (clientName === undefined && mail && mail.direction === 'in') {
        const name = typeof mail.from_name === 'string' && mail.from_name.trim() !== '' ? mail.from_name : typeof mail.from === 'string' ? mail.from : '';
        clientName = name || 'Cliente';
    }
    // v0.1.466 — lo escribió una automatización: se nombra como tal.
    const auto = row.userId <= 0 ? readAutomationCommentMark(row.metadata) : null;
    return {
        id: row.id,
        list_id: row.listId,
        record_id: row.recordId,
        user_id: row.userId,
        user_name: auto ? automationCommentAuthor(auto.name) : userName,
        // Un raíz eliminado que conserva sus respuestas viaja SIN su texto.
        body: deleted ? '' : row.body,
        kind: row.kind as CommentKind,
        parent_id: row.parentId,
        metadata: deleted ? {} : row.metadata,
        visibility: commentVisibility(row.visibility),
        from_client: clientName !== undefined,
        author_name: clientName ?? null,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        reactions: deleted ? [] : (reactions ?? []),
        deleted,
        // v0.1.507 (C11) — a quién le toca y si ya se resolvió.
        assigned_to: deleted ? null : (row.assignedTo ?? null),
        resolved_at: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        resolved_by: row.resolvedBy ?? null,
    };
}

function commentNotFound(id: number): NotFoundException {
    return new NotFoundException({
        code: 'comment_not_found',
        message: `Comentario ${id} no encontrado`,
        data: { status: 404 },
    });
}

/**
 * Claves de `metadata` que sólo escribe el servidor: `email` (la mesa de ayuda:
 * con `direction: 'in'` el comentario se muestra como escrito por el CLIENTE,
 * con su nombre y su correo), `agent` (lo escribió un agente de IA) y, v0.1.466,
 * `automation` (lo escribió una automatización). Una persona no puede fabricar
 * un «correo del cliente» ni firmar como un agente o una automatización.
 */
export const RESERVED_COMMENT_METADATA_KEYS = ['email', 'agent', 'automation'] as const;

export function stripReservedCommentMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(metadata)) {
        if (!(RESERVED_COMMENT_METADATA_KEYS as readonly string[]).includes(k)) out[k] = v;
    }
    return out;
}

function reservedCommentMetadata(metadata: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!metadata || typeof metadata !== 'object') return out;
    for (const k of RESERVED_COMMENT_METADATA_KEYS) {
        if (k in (metadata as Record<string, unknown>)) out[k] = (metadata as Record<string, unknown>)[k];
    }
    return out;
}
