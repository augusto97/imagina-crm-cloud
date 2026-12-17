import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
    FALLBACK_TIME_ZONE,
    addDaysYmd,
    buildTimesheetGrid,
    formatHours,
    jsonbKeyForField,
    resolveTitleFieldId,
    weekDays,
    weekStartOf,
    zonedToday,
    type DecideTimesheetInput,
    type SubmitTimesheetInput,
    type TeamTimesheetRow,
    type TimesheetDto,
    type TimesheetStatus,
    type TimesheetSubmissionDto,
} from '@imagina-base/shared';
import { and, eq, gte, inArray, isNull, lte, notInArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { memberships, records, timeEntries, timesheetWeeks, users } from '../db/schema';
import { FieldsService } from '../fields/fields.service';
import { effectivePermissions, listRowInScope } from '../lists/list-acl';
import { ListsService } from '../lists/lists.service';
import { NotifyHub } from '../notifications/notify-hub';
import type { Actor } from '../records/records.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';

type WeekRow = typeof timesheetWeeks.$inferSelect;

const isApprover = (a: Actor): boolean => a.role === 'admin' || a.role === 'manager';

/** «14/12» (la semana se nombra por su lunes). */
const shortDate = (ymd: string): string => `${Number(ymd.slice(8, 10))}/${Number(ymd.slice(5, 7))}`;

/**
 * v0.1.508 (I11) — Una semana APROBADA queda cerrada: no se agrega, cambia ni
 * borra tiempo de esa persona en esos días (lo llama el registro de tiempo).
 */
export async function assertTimesheetOpen(tx: Tx, tenantId: number, userId: number | null, workDate: string): Promise<void> {
    if (userId === null) return;
    const [row] = await tx
        .select({ status: timesheetWeeks.status })
        .from(timesheetWeeks)
        .where(and(eq(timesheetWeeks.tenantId, tenantId), eq(timesheetWeeks.userId, userId), eq(timesheetWeeks.weekStart, weekStartOf(workDate.slice(0, 10)))))
        .limit(1);
    if (row?.status === 'approved') {
        throw new ConflictException({
            code: 'timesheet_locked',
            message: 'Esa semana ya está aprobada: para cambiar sus horas, quien aprueba tiene que rechazarla primero.',
            data: { status: 409 },
        });
    }
}

/**
 * v0.1.508 (I11) — Hoja de horas semanal con aprobación, sobre el registro de
 * tiempo de siempre. La persona ve y envía su semana; un admin o un manager
 * ve las del equipo y las aprueba o rechaza.
 */
@Injectable()
export class TimesheetService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly lists: ListsService,
        private readonly fields: FieldsService,
        @Optional() private readonly timeZones?: TenantTimeZones,
        @Optional() private readonly notify?: NotifyHub,
    ) {}

    private async weekOf(tenantId: number, raw: string | undefined): Promise<string> {
        if (raw) return weekStartOf(raw);
        const tz = (await this.timeZones?.get(tenantId)) ?? FALLBACK_TIME_ZONE;
        return weekStartOf(zonedToday(tz));
    }

    /** La semana de una persona: la propia, o la de otra si quien mira aprueba. */
    async week(tenantId: number, actor: Actor, userId: number, rawWeek?: string): Promise<TimesheetDto> {
        if (userId !== actor.userId && !isApprover(actor)) {
            throw new ForbiddenException({ code: 'forbidden', message: 'Sólo un admin o un manager ve las horas de otra persona', data: { status: 403 } });
        }
        const weekStart = await this.weekOf(tenantId, rawWeek);
        const weekEnd = addDaysYmd(weekStart, 6);
        const allLists = await this.lists.list(tenantId);
        const fieldsByList = await this.fields.listByTenantGrouped(tenantId);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const entries = await tx
                .select({
                    recordId: timeEntries.recordId,
                    listId: timeEntries.listId,
                    workDate: timeEntries.workDate,
                    seconds: timeEntries.seconds,
                    running: sql<boolean>`${timeEntries.source} = 'timer' AND ${timeEntries.endedAt} IS NULL`,
                    data: records.data,
                    createdBy: records.createdBy,
                })
                .from(timeEntries)
                .innerJoin(records, and(eq(records.id, timeEntries.recordId), isNull(records.deletedAt)))
                .where(and(eq(timeEntries.tenantId, tenantId), eq(timeEntries.userId, userId), gte(timeEntries.workDate, weekStart), lte(timeEntries.workDate, weekEnd)));
            const grid = buildTimesheetGrid(
                weekStart,
                entries.map((e) => ({ record_id: e.recordId, work_date: e.workDate, seconds: e.seconds })),
            );
            const info = new Map<number, { listId: number; data: Record<string, unknown>; createdBy: number }>();
            for (const e of entries) info.set(e.recordId, { listId: e.listId, data: (e.data ?? {}) as Record<string, unknown>, createdBy: e.createdBy });
            const rows = [...grid.rows.entries()]
                .map(([recordId, seconds]) => {
                    const meta = info.get(recordId)!;
                    const list = allLists.find((l) => l.id === meta.listId);
                    // SEC-49 (H3) — las horas cuentan siempre, pero el nombre de la lista y
                    // el título del registro sólo si quien mira puede VER ese registro
                    // (una lista que su rol no ve, o un registro fuera de su alcance).
                    const visible = !!list && listRowInScope(list.settings, actor, 'view', { id: recordId, createdBy: meta.createdBy, data: meta.data });
                    if (!visible) {
                        return {
                            list_id: meta.listId,
                            list_slug: String(meta.listId),
                            list_name: '',
                            record_id: recordId,
                            record_title: `Registro #${recordId}`,
                            seconds,
                            total: seconds.reduce((a, b) => a + b, 0),
                        };
                    }
                    const fields = fieldsByList.get(meta.listId) ?? [];
                    const titleId = resolveTitleFieldId(fields, list.settings as Record<string, unknown>);
                    const titleField = titleId !== null ? fields.find((f) => f.id === titleId) : undefined;
                    const hidden = effectivePermissions(list.settings, actor).fields_hidden;
                    const raw = titleField && !hidden.includes(titleField.slug) ? meta.data[jsonbKeyForField(titleField.id)] : null;
                    return {
                        list_id: meta.listId,
                        list_slug: list.slug,
                        list_name: list.name,
                        record_id: recordId,
                        record_title: typeof raw === 'string' && raw.trim() ? raw.trim() : `Registro #${recordId}`,
                        seconds,
                        total: seconds.reduce((a, b) => a + b, 0),
                    };
                })
                .sort((a, b) => b.total - a.total || a.record_title.localeCompare(b.record_title));
            const [sub] = await tx
                .select()
                .from(timesheetWeeks)
                .where(and(eq(timesheetWeeks.tenantId, tenantId), eq(timesheetWeeks.userId, userId), eq(timesheetWeeks.weekStart, weekStart)))
                .limit(1);
            const names = await this.names(tx, [userId, sub?.decidedBy ?? 0]);
            return {
                user_id: userId,
                user_name: names.get(userId) ?? null,
                week_start: weekStart,
                days: weekDays(weekStart),
                rows,
                day_totals: grid.dayTotals,
                total: grid.total,
                running: entries.some((e) => e.running),
                submission: sub ? toSubmission(sub, names) : null,
            };
        });
    }

    /** Enviar la semana propia a aprobar (o volver a enviarla tras un rechazo). */
    async submit(tenantId: number, actor: Actor, input: SubmitTimesheetInput): Promise<TimesheetDto> {
        const current = await this.week(tenantId, actor, actor.userId, input.week_start);
        if (current.total <= 0) {
            throw new BadRequestException({ code: 'timesheet_empty', message: 'Esa semana no tiene tiempo registrado', data: { status: 400 } });
        }
        if (current.submission?.status === 'approved') {
            throw new ConflictException({ code: 'timesheet_approved', message: 'Esa semana ya está aprobada', data: { status: 409 } });
        }
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .insert(timesheetWeeks)
                .values({ tenantId, userId: actor.userId, weekStart: current.week_start, status: 'submitted', totalSeconds: current.total, note: input.note ?? '' })
                .onConflictDoUpdate({
                    target: [timesheetWeeks.tenantId, timesheetWeeks.userId, timesheetWeeks.weekStart],
                    set: { status: 'submitted', totalSeconds: current.total, note: input.note ?? '', submittedAt: new Date(), decidedBy: null, decidedAt: null, decisionNote: '' },
                }),
        );
        const approvers = await this.approverIds(tenantId, actor.userId);
        if (approvers.length > 0) {
            this.notify?.emit({
                type: 'timesheet',
                tenantId,
                actorId: actor.userId,
                userIds: approvers,
                title: `${current.user_name ?? 'Alguien del equipo'} envió sus horas de la semana del ${shortDate(current.week_start)}`,
                body: `Total: ${formatHours(current.total)}.${input.note ? ` Nota: ${input.note}` : ''} Revísalas en Mi trabajo → Horas.`,
            });
        }
        return this.week(tenantId, actor, actor.userId, current.week_start);
    }

    /** Las personas del equipo con su total de la semana y en qué va su hoja. */
    async team(tenantId: number, actor: Actor, rawWeek?: string): Promise<{ week_start: string; rows: TeamTimesheetRow[] }> {
        if (!isApprover(actor)) throw new ForbiddenException({ code: 'forbidden', message: 'Sólo un admin o un manager ve las horas del equipo', data: { status: 403 } });
        const weekStart = await this.weekOf(tenantId, rawWeek);
        const weekEnd = addDaysYmd(weekStart, 6);
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const people = await tx
                .select({ userId: memberships.userId, name: sql<string>`coalesce(nullif(trim(${users.name}), ''), ${users.email})` })
                .from(memberships)
                .innerJoin(users, eq(users.id, memberships.userId))
                .where(and(eq(memberships.tenantId, tenantId), notInArray(memberships.role, ['client', 'guest']), isNull(users.disabledAt)));
            const totals = await tx
                .select({ userId: timeEntries.userId, total: sql<number>`coalesce(sum(${timeEntries.seconds}), 0)::int` })
                .from(timeEntries)
                .innerJoin(records, and(eq(records.id, timeEntries.recordId), isNull(records.deletedAt)))
                .where(and(eq(timeEntries.tenantId, tenantId), gte(timeEntries.workDate, weekStart), lte(timeEntries.workDate, weekEnd)))
                .groupBy(timeEntries.userId);
            const subs = await tx.select().from(timesheetWeeks).where(and(eq(timesheetWeeks.tenantId, tenantId), eq(timesheetWeeks.weekStart, weekStart)));
            const names = await this.names(tx, subs.map((s) => s.decidedBy ?? 0));
            const totalOf = new Map(totals.map((t) => [t.userId, Number(t.total)]));
            const subOf = new Map(subs.map((s) => [s.userId, s]));
            const rows = people
                .map((p) => ({ user_id: p.userId, user_name: p.name, total: totalOf.get(p.userId) ?? 0, submission: subOf.has(p.userId) ? toSubmission(subOf.get(p.userId)!, names) : null }))
                // Primero lo que espera decisión; después quien registró más.
                .sort((a, b) => Number(b.submission?.status === 'submitted') - Number(a.submission?.status === 'submitted') || b.total - a.total || a.user_name.localeCompare(b.user_name));
            return { week_start: weekStart, rows };
        });
    }

    /** Aprobar o rechazar una semana enviada (un admin o un manager; la propia sólo un admin). */
    async decide(tenantId: number, actor: Actor, id: number, input: DecideTimesheetInput): Promise<TimesheetSubmissionDto> {
        if (!isApprover(actor)) throw new ForbiddenException({ code: 'forbidden', message: 'Sólo un admin o un manager aprueba horas', data: { status: 403 } });
        const out = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx.select().from(timesheetWeeks).where(and(eq(timesheetWeeks.tenantId, tenantId), eq(timesheetWeeks.id, id))).limit(1);
            if (!row) throw new NotFoundException({ code: 'not_found', message: 'Esa hoja de horas no existe', data: { status: 404 } });
            if (row.userId === actor.userId && actor.role !== 'admin') {
                throw new ForbiddenException({ code: 'forbidden', message: 'Tus propias horas las aprueba otra persona', data: { status: 403 } });
            }
            if (row.status !== 'submitted') {
                throw new ConflictException({ code: 'timesheet_not_pending', message: 'Esa semana ya tiene una decisión', data: { status: 409 } });
            }
            const status: TimesheetStatus = input.decision === 'approve' ? 'approved' : 'rejected';
            const [updated] = await tx
                .update(timesheetWeeks)
                .set({ status, decidedBy: actor.userId, decidedAt: new Date(), decisionNote: input.note ?? '' })
                .where(eq(timesheetWeeks.id, id))
                .returning();
            return toSubmission(updated!, await this.names(tx, [actor.userId]));
        });
        this.notify?.emit({
            type: 'timesheet',
            tenantId,
            actorId: actor.userId,
            userIds: [out.user_id],
            title:
                out.status === 'approved'
                    ? `Aprobaron tus horas de la semana del ${shortDate(out.week_start)}`
                    : `Rechazaron tus horas de la semana del ${shortDate(out.week_start)}`,
            body: out.status === 'approved' ? `Total: ${formatHours(out.total_seconds)}.` : out.decision_note ? `Motivo: ${out.decision_note}` : 'Revísalas y vuelve a enviarlas.',
        });
        return out;
    }

    private async approverIds(tenantId: number, exceptUserId: number): Promise<number[]> {
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ userId: memberships.userId })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), inArray(memberships.role, ['admin', 'manager']))),
        );
        return rows.map((r) => r.userId).filter((u) => u !== exceptUserId);
    }

    private async names(tx: Tx, ids: number[]): Promise<Map<number, string>> {
        const clean = [...new Set(ids.filter((i) => i > 0))];
        if (clean.length === 0) return new Map();
        const rows = await tx
            .select({ id: users.id, name: sql<string>`coalesce(nullif(trim(${users.name}), ''), ${users.email})` })
            .from(users)
            .where(inArray(users.id, clean));
        return new Map(rows.map((r) => [r.id, r.name]));
    }
}

function toSubmission(row: WeekRow, names: Map<number, string>): TimesheetSubmissionDto {
    return {
        id: row.id,
        user_id: row.userId,
        week_start: row.weekStart,
        status: (['submitted', 'approved', 'rejected'] as const).includes(row.status as TimesheetStatus) ? (row.status as TimesheetStatus) : 'submitted',
        total_seconds: row.totalSeconds,
        note: row.note,
        submitted_at: row.submittedAt.toISOString(),
        decided_by: row.decidedBy ?? null,
        decided_by_name: row.decidedBy ? (names.get(row.decidedBy) ?? null) : null,
        decided_at: row.decidedAt ? row.decidedAt.toISOString() : null,
        decision_note: row.decisionNote,
    };
}
