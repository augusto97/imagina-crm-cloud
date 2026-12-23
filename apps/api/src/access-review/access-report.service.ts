import { Injectable } from '@nestjs/common';
import {
    ACCESS_OUTSIDE_LABELS,
    ACCESS_ROLE_LABELS,
    CAPABILITY_GROUPS,
    GUEST_LEVEL_LABELS,
    SCOPE_LABELS,
    accessNoticeText,
    accessSourceText,
    accessSummaryText,
    buildXlsxWorkbook,
    guestShareIssueText,
    resolveTimeZone,
    zonedDayAndMinute,
    type AccessNotice,
    type AccessOutsideItem,
    type AccessPersonState,
    type AccessReviewList,
    type AccessReviewSummary,
    type Capability,
    type PlanModule,
    type XlsxBookSheet,
} from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { loadAclSubjects } from '../authz/acl-subjects';
import type { Tx } from '../db/client';
import { tenants } from '../db/schema';
import { csvLine } from '../export/export.service';
import { FieldsService } from '../fields/fields.service';
import type { AclSubject } from '../lists/list-acl';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import { AccessGuestsService, isDead, type GuestIndex } from './access-guests.service';
import { evaluateList, loadAccessData, type AccessData } from './access-matrix';
import { AccessOutsideService, type OutsideFound } from './access-outside.service';
import { STAFF, loadPeople, type PersonRow } from './access-people';
import { AccessReviewService } from './access-review.service';

/** Cuántos avisos de cada clase: pocos y accionables (el resto está en su pestaña). */
const MAX_PER_KIND = 3;

/** Registros de invitados que se detallan en la descarga. */
const EXPORT_RECORDS = 20_000;

const STATE_LABELS: Record<AccessPersonState, string> = {
    active: 'Activa',
    pending: 'Invitación sin aceptar',
    not_joined: 'Todavía no entró',
    disabled: 'Cuenta desactivada',
};

/** El resumen (cuentas y avisos) y la descarga de la revisión entera. */
@Injectable()
export class AccessReportService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly fields: FieldsService,
        private readonly review: AccessReviewService,
        private readonly guests: AccessGuestsService,
        private readonly outside: AccessOutsideService,
        private readonly timeZones: TenantTimeZones,
        private readonly audit: AuditService,
    ) {}

    async summary(tenantId: number, disabledModules: readonly PlanModule[]): Promise<AccessReviewSummary> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const people = await loadPeople(tx, tenantId, { roles: STAFF });
            const guests = await this.guests.index(tx, tenantId);
            const outside = await this.outside.collect(tx, tenantId, disabledModules);
            const groups = await this.review.groups(tx, tenantId, disabledModules);
            return {
                counts: {
                    people: people.length,
                    admins: people.filter((p) => p.role === 'admin').length,
                    guests: guests.people.length,
                    outside: outside.items.filter((i) => i.state === 'open').length,
                },
                notices: noticesOf(people, guests, outside),
                ...groups,
            };
        });
    }

    async export(
        tenantId: number,
        actorId: number,
        disabledModules: readonly PlanModule[],
        input: { format: 'xlsx' | 'csv'; section: 'people' | 'guests' | 'outside' },
    ): Promise<{ bytes: Buffer; filename: string }> {
        const tz = resolveTimeZone(await this.timeZones.orUtc(tenantId));
        const today = zonedDayAndMinute(new Date(), tz).ymd;
        const day = (iso: string | null): string => (iso === null ? '' : zonedDayAndMinute(new Date(iso), tz).ymd);
        const seenText = (p: { state: AccessPersonState; last_seen_at: string | null; seen_since: string }): string => {
            if (p.last_seen_at) return day(p.last_seen_at);
            return p.state === 'pending' || p.state === 'not_joined' ? 'Nunca entró' : `Sin entrar desde el ${day(p.seen_since)}`;
        };
        const wants = (section: 'people' | 'guests' | 'outside'): boolean => input.format === 'xlsx' || input.section === section;
        const found = await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [tenant] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            const people = wants('people') ? await loadPeople(tx, tenantId, { roles: STAFF }) : [];
            const subjects = await loadAclSubjects(tx, tenantId, people.map((p) => p.user_id));
            // Una persona cuyo rol propio no está en el plan trabaja con su rol base.
            for (const p of people) if (!subjects.get(p.user_id)?.customRoleId) p.role_name = ACCESS_ROLE_LABELS[p.role];
            const index = wants('guests') ? await this.guests.index(tx, tenantId) : null;
            return {
                company: tenant?.name ?? '',
                people,
                subjects,
                access: wants('people') ? await loadAccessData(tx, tenantId, this.fields) : null,
                index,
                guests: index ? await this.guests.toGuests(tx, tenantId, index, index.people, EXPORT_RECORDS) : [],
                outside: wants('outside') ? await this.outside.collect(tx, tenantId, disabledModules) : null,
                logged: await this.logExport(tx, tenantId, actorId, input),
            };
        });

        const matrix = found.access ? await matrixOf(found.access, found.people, found.subjects) : [];
        const guestRows = found.guests.flatMap((g) => {
            const who = [g.name, g.email, STATE_LABELS[g.state], seenText(g)];
            const lists = g.lists.map((l) => [...who, 'Lista entera', l.name, '', GUEST_LEVEL_LABELS[l.level], 'Sí', l.shared_by ?? '', day(l.shared_at)]);
            const records = g.records.map((r) => [
                ...who,
                'Registro',
                r.list_name,
                r.title,
                GUEST_LEVEL_LABELS[r.level],
                r.issue ? guestShareIssueText(r.issue, r.shared_by) : 'Sí',
                r.shared_by ?? '',
                day(r.shared_at),
            ]);
            const own = [...lists, ...records];
            return own.length > 0 ? own : [[...who, 'Nada', '', '', '', '', '', '']];
        });
        const outsideRows = (found.outside?.items ?? []).map((i) => outsideRow(i, day));

        if (input.format === 'csv') {
            const [header, rows] =
                input.section === 'guests'
                    ? [GUEST_HEADER, guestRows]
                    : input.section === 'outside'
                      ? [OUTSIDE_HEADER, outsideRows]
                      : [PEOPLE_LONG_HEADER, matrix.flatMap(({ person, lists }) => lists.map((l) => longRow(person, l)))];
            const name = { people: 'personas', guests: 'invitados', outside: 'hacia-afuera' }[input.section];
            return {
                bytes: Buffer.from(`\ufeff${[header, ...rows].map((r) => csvLine(r, ',')).join('')}`, 'utf8'),
                filename: `revision-de-accesos-${name}-${today}.csv`,
            };
        }

        const notices = noticesOf(found.people, found.index!, found.outside!);
        const listNames = found.access!.lists.map((l) => l.name);
        const sheets: XlsxBookSheet[] = [
            {
                name: 'Resumen',
                rows: [
                    [`Revisión de accesos de ${found.company}`],
                    ['Fecha', today],
                    ['Personas del equipo', found.people.length],
                    ['Personas de afuera', found.guests.length],
                    ['Abierto hacia afuera', found.outside!.items.filter((i) => i.state === 'open').length],
                    [],
                    ['Para revisar'],
                    ...(notices.length > 0 ? notices.map((n) => [accessNoticeText(n)]) : [['Nada que llame la atención']]),
                ],
                titleRows: [0, 6],
                widths: [44, 18],
            },
            {
                name: 'Personas',
                headerRows: [0],
                rows: [
                    ['Nombre', 'Correo', 'Rol', 'Equipos', 'Estado', 'Última entrada', ...listNames],
                    ...matrix.map(({ person: p, lists }) => [
                        p.name,
                        p.email,
                        p.role_name,
                        p.teams.map((t) => t.name).join(', '),
                        STATE_LABELS[p.state],
                        seenText(p),
                        ...lists.map((l) => accessSummaryText(l)),
                    ]),
                ],
            },
            {
                name: 'Excepciones y campos',
                headerRows: [0],
                rows: [
                    PEOPLE_LONG_HEADER,
                    ...matrix.flatMap(({ person, lists }) =>
                        lists.filter((l) => l.source.kind === 'person' || l.source.kind === 'teams' || l.hidden_fields.length > 0 || l.readonly_fields.length > 0).map((l) => longRow(person, l)),
                    ),
                ],
            },
            {
                name: 'Funciones',
                headerRows: [0],
                rows: [
                    ['Nombre', 'Rol', ...FUNCTIONS.map((f) => f.label)],
                    ...found.people.map((p) => {
                        const caps = new Set<Capability>(found.subjects.get(p.user_id)?.capabilities ?? []);
                        return [p.name, p.role_name, ...FUNCTIONS.map((f) => (caps.has(f.capability) ? 'Sí' : 'No'))];
                    }),
                ],
            },
            { name: 'Invitados', headerRows: [0], rows: [GUEST_HEADER, ...guestRows] },
            { name: 'Hacia afuera', headerRows: [0], rows: [OUTSIDE_HEADER, ...outsideRows] },
        ];
        return { bytes: Buffer.from(buildXlsxWorkbook(sheets)), filename: `revision-de-accesos-${today}.xlsx` };
    }

    private logExport(tx: Tx, tenantId: number, actorId: number, input: { format: string; section: string }): Promise<unknown> {
        return this.audit.logInTx(tx, {
            tenantId,
            userId: actorId,
            action: 'access.export',
            targetType: 'workspace',
            meta: { format: input.format, ...(input.format === 'csv' ? { section: input.section } : {}) },
        });
    }
}

// ─────────── Avisos ───────────

export function noticesOf(people: readonly PersonRow[], guests: GuestIndex, outside: OutsideFound): AccessNotice[] {
    const out: AccessNotice[] = [];

    // Registros compartidos que dejaron de abrir, por quien los compartió.
    const dead = new Map<string, { who: string | null; reason: 'gone' | 'cannot_see'; records: Set<number> }>();
    for (const s of [...guests.shares.values()].flat()) {
        if (!isDead(s) || s.issue === 'record_trashed') continue;
        const reason = s.issue === 'sharer_cannot_see' ? 'cannot_see' : 'gone';
        const key = `${reason}:${s.createdBy ?? 0}`;
        const hit = dead.get(key) ?? { who: s.by, reason, records: new Set<number>() };
        hit.records.add(s.recordId);
        dead.set(key, hit);
    }
    out.push(
        ...[...dead.values()]
            .map((d): AccessNotice & { records: number } => ({ kind: 'shares_dead', who: d.who, reason: d.reason, records: d.records.size }))
            .sort((a, b) => b.records - a.records)
            .slice(0, MAX_PER_KIND),
    );

    // Listas enteras en manos de gente de afuera.
    const whole = new Map<number, { name: string; people: number; editors: number }>();
    for (const { list, level } of [...guests.wholeLists.values()].flat()) {
        const hit = whole.get(list.id) ?? { name: list.name, people: 0, editors: 0 };
        hit.people += 1;
        if (level === 'edit') hit.editors += 1;
        whole.set(list.id, hit);
    }
    out.push(
        ...[...whole.entries()]
            .sort(([, a], [, b]) => b.people - a.people || b.editors - a.editors)
            .slice(0, MAX_PER_KIND)
            .map(([list_id, l]): AccessNotice => ({ kind: 'guest_whole_list', list_id, list_name: l.name, people: l.people, editors: l.editors })),
    );

    out.push(...outside.publicContact.slice(0, MAX_PER_KIND).map((p): AccessNotice => ({ kind: 'public_contact', ...p })));

    const tokens = outside.items.filter((i) => (i.kind === 'token' || i.kind === 'app') && i.state === 'open' && i.warning !== null).length;
    if (tokens > 0) out.push({ kind: 'tokens_idle', tokens });
    const idleGuests = guests.people.filter((p) => p.idle).length;
    if (idleGuests > 0) out.push({ kind: 'guests_idle', people: idleGuests });
    const idleStaff = people.filter((p) => p.idle && p.state !== 'disabled').length;
    if (idleStaff > 0) out.push({ kind: 'members_idle', people: idleStaff });
    return out;
}

// ─────────── Filas de la descarga ───────────

const FUNCTIONS = CAPABILITY_GROUPS.flatMap((g) => g.items);

const PEOPLE_LONG_HEADER = ['Nombre', 'Correo', 'Rol', 'Equipos', 'Lista', 'Ve', 'Crea', 'Edita', 'Elimina', 'Por qué', 'Campos ocultos', 'Campos de sólo lectura'];
const GUEST_HEADER = ['Nombre', 'Correo', 'Estado', 'Última entrada', 'Qué tiene', 'Lista', 'Registro', 'Nivel', '¿Abre hoy?', 'Se lo compartió', 'Desde'];
const OUTSIDE_HEADER = ['Tipo', 'Nombre', 'Detalle', 'Estado', 'Campos', 'Registros', 'Para revisar', 'Último uso', 'Creado', 'Vence', 'Termina en'];

function longRow(p: PersonRow, l: AccessReviewList): string[] {
    return [
        p.name,
        p.email,
        p.role_name,
        p.teams.map((t) => t.name).join(', '),
        l.name,
        SCOPE_LABELS[l.view],
        l.create ? 'Sí' : 'No',
        SCOPE_LABELS[l.edit],
        SCOPE_LABELS[l.delete],
        accessSourceText(l.source),
        l.hidden_fields.map((f) => f.label).join(', '),
        l.readonly_fields.map((f) => f.label).join(', '),
    ];
}

function outsideRow(i: AccessOutsideItem, day: (iso: string | null) => string): string[] {
    return [
        ACCESS_OUTSIDE_LABELS[i.kind].title,
        i.name,
        i.detail,
        i.state === 'open' ? 'Abierto' : (i.state_note ?? 'No abre'),
        i.fields.join(', '),
        i.records === null ? '' : String(i.records),
        i.warning ?? '',
        day(i.last_used_at),
        day(i.created_at),
        i.expires_at === null ? '' : i.expires_at.length === 10 ? i.expires_at : day(i.expires_at),
        i.hint ? `…${i.hint}` : '',
    ];
}

/** 300 personas × 200 listas es sólo cálculo, pero largo: se suelta el proceso cada tantas personas. */
async function matrixOf(data: AccessData, people: readonly PersonRow[], subjects: ReadonlyMap<number, AclSubject>): Promise<Array<{ person: PersonRow; lists: AccessReviewList[] }>> {
    const out: Array<{ person: PersonRow; lists: AccessReviewList[] }> = [];
    for (const person of people) {
        const who = subjects.get(person.user_id);
        if (!who) continue;
        out.push({ person, lists: data.lists.map((l) => evaluateList(data, l, who)) });
        if (out.length % 25 === 0) await new Promise((r) => setImmediate(r));
    }
    return out;
}
