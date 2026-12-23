import { Injectable, NotFoundException } from '@nestjs/common';
import {
    ACCESS_IDLE_DAYS,
    ACCESS_OUTSIDE_KINDS,
    ACCESS_ROLE_LABELS,
    WEBHOOK_EVENT_LABELS,
    formAskedFieldIds,
    formConfigSchema,
    readContactWidgetConfig,
    readShopConfig,
    resolveTimeZone,
    type AccessOutside,
    type AccessOutsideItem,
    type PlanModule,
    type Role,
    type WebhookEvent,
} from '@imagina-base/shared';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import type { Tx } from '../db/client';
import {
    automationHooks,
    automations,
    bookingPages,
    contactWidgets,
    dashboards,
    fields,
    forms,
    lists,
    memberships,
    oauthClients,
    personalAccessTokens,
    portalLinks,
    publicDashboards,
    publicLists,
    records,
    shops,
    users,
    webhookSubscriptions,
} from '../db/schema';
import { NOT_PUBLIC_TYPES, canonicalPublicSettings, isExpired } from '../public-lists/public-lists.service';
import { TenantDb } from '../tenancy/tenant-db.service';
import { TenantTimeZones } from '../tenancy/tenant-time-zone.service';
import { isIdle } from './access-people';

/** Cuántos se muestran por grupo (el total viaja aparte). */
const PER_GROUP = 100;
/** Datos de contacto: si una lista pública los muestra, se avisa. */
const CONTACT_TYPES: ReadonlySet<string> = new Set(['email', 'phone']);

interface ListRef {
    id: number;
    slug: string;
    name: string;
    publicCfg: unknown;
    portalOn: boolean | null;
}
type FieldRef = typeof fields.$inferSelect;

export interface OutsideFound {
    items: AccessOutsideItem[];
    /** Listas públicas que hoy le muestran correos o teléfonos a cualquiera. */
    publicContact: Array<{ list_id: number; list_name: string; list_slug: string; fields: string[] }>;
}

/**
 * Revisión de accesos — «Hacia afuera»: todo lo que hoy responde a alguien sin
 * cuenta (enlaces públicos, formularios, tiendas…) y los programas que entran
 * con el acceso de una persona. Sólo lee la configuración que cada módulo ya
 * tiene; los secretos y los enlaces completos NUNCA viajan (como mucho, sus
 * últimos 4 caracteres). Cada uno se apaga en su propio ajuste (`href`); aquí
 * sólo se anula lo que hasta ahora nadie más que su dueño podía anular: tokens
 * y apps conectadas.
 */
@Injectable()
export class AccessOutsideService {
    constructor(
        private readonly tenantDb: TenantDb,
        private readonly timeZones: TenantTimeZones,
        private readonly audit: AuditService,
    ) {}

    async outside(tenantId: number, disabledModules: readonly PlanModule[], perGroup = PER_GROUP): Promise<AccessOutside> {
        const { items } = await this.tenantDb.withTenant(tenantId, (tx) => this.collect(tx, tenantId, disabledModules));
        return {
            groups: ACCESS_OUTSIDE_KINDS.flatMap((kind) => {
                const own = items.filter((i) => i.kind === kind);
                return own.length > 0 ? [{ kind, items: own.slice(0, perGroup), total: own.length }] : [];
            }),
        };
    }

    async collect(tx: Tx, tenantId: number, disabledModules: readonly PlanModule[]): Promise<OutsideFound> {
        const off = (module: PlanModule): boolean => disabledModules.includes(module);
        const listRows: ListRef[] = await tx
            .select({
                id: lists.id,
                slug: lists.slug,
                name: lists.name,
                publicCfg: sql<unknown>`${lists.settings} -> 'public'`,
                portalOn: sql<boolean | null>`CASE ${lists.settings} -> 'portal' ->> 'enabled' WHEN 'true' THEN true WHEN 'false' THEN false END`,
            })
            .from(lists)
            .where(eq(lists.tenantId, tenantId));
        const byId = new Map(listRows.map((l) => [l.id, l]));
        const timeZone = resolveTimeZone(await this.timeZones.orUtc(tenantId, tx));

        const formRows = await tx.select().from(forms).where(and(eq(forms.tenantId, tenantId), eq(forms.enabled, true))).orderBy(desc(forms.id));
        const shopRows = await tx.select().from(shops).where(and(eq(shops.tenantId, tenantId), eq(shops.enabled, true))).orderBy(desc(shops.id));
        const publicRows = await tx.select().from(publicLists).where(eq(publicLists.tenantId, tenantId));
        const fieldsOf = await this.fieldsOf(tx, tenantId, [...formRows.map((f) => f.listId), ...shopRows.map((s) => s.listId), ...publicRows.map((p) => p.listId)]);

        const out: AccessOutsideItem[] = [];
        const publicContact: OutsideFound['publicContact'] = [];
        const add = (item: Partial<AccessOutsideItem> & Pick<AccessOutsideItem, 'id' | 'kind' | 'name' | 'detail'>, closed?: { module?: PlanModule; note?: string }): void => {
            const byPlan = closed?.module !== undefined && off(closed.module);
            const note = byPlan ? 'El plan de la empresa no lo incluye: hoy no abre' : (closed?.note ?? item.state_note ?? null);
            out.push({
                fields: [],
                records: null,
                warning: null,
                last_used_at: null,
                created_at: null,
                expires_at: null,
                hint: null,
                href: null,
                revocable: false,
                ...item,
                state: byPlan || closed?.note ? 'off' : (item.state ?? 'open'),
                state_note: note,
            });
        };

        // ── Listas públicas ──
        const counts = await this.recordCounts(tx, tenantId, publicRows.map((p) => p.listId));
        for (const p of publicRows) {
            const list = byId.get(p.listId);
            if (!list) continue;
            const own = fieldsOf.get(list.id) ?? [];
            const cfg = canonicalPublicSettings(list.publicCfg, own);
            if (!cfg.enabled) continue;
            const shown = cfg.visible_field_ids.flatMap((id) => own.filter((f) => f.id === id && !NOT_PUBLIC_TYPES.has(f.type)));
            const contact = shown.filter((f) => CONTACT_TYPES.has(f.type)).map((f) => f.label);
            const expired = cfg.expires_at !== null && isExpired(cfg.expires_at, timeZone);
            if (contact.length > 0 && !expired && !off('public_sharing')) publicContact.push({ list_id: list.id, list_name: list.name, list_slug: list.slug, fields: contact });
            add(
                {
                    id: String(list.id),
                    kind: 'public_list',
                    name: list.name,
                    detail: cfg.view_id === null ? 'Muestra todos los registros de la lista' : 'Muestra sólo los registros de una vista guardada',
                    fields: shown.map((f) => f.label),
                    records: cfg.view_id === null ? (counts.get(list.id) ?? 0) : null,
                    state: expired ? 'expired' : 'open',
                    state_note: expired ? 'El enlace venció: hoy no abre' : null,
                    warning: contact.length > 0 && !expired ? `Le muestra a cualquiera: ${contact.join(', ')}` : null,
                    created_at: p.createdAt.toISOString(),
                    expires_at: cfg.expires_at,
                    hint: p.token.slice(-4),
                    href: `/lists/${list.slug}/edit?s=compartir`,
                },
                { module: 'public_sharing' },
            );
        }

        // ── Tableros ──
        const boards = await tx
            .select({ row: publicDashboards, name: dashboards.name })
            .from(publicDashboards)
            .innerJoin(dashboards, eq(dashboards.id, publicDashboards.dashboardId))
            .where(eq(publicDashboards.tenantId, tenantId))
            .orderBy(desc(publicDashboards.createdAt));
        const tokenRows = await tx
            .select({ row: personalAccessTokens, app: oauthClients.clientName })
            .from(personalAccessTokens)
            .leftJoin(oauthClients, eq(oauthClients.clientId, personalAccessTokens.clientId))
            // Sin RLS a propósito (se busca antes de saber la empresa): el filtro va a mano.
            .where(
                and(
                    eq(personalAccessTokens.tenantId, tenantId),
                    isNull(personalAccessTokens.revokedAt),
                    // Una app conectada que ya venció no abre nada ni se puede renovar.
                    or(isNull(personalAccessTokens.clientId), sql`${personalAccessTokens.refreshExpiresAt} > now()`),
                ),
            )
            .orderBy(desc(personalAccessTokens.id));
        const hookRows = await tx.select().from(webhookSubscriptions).where(and(eq(webhookSubscriptions.tenantId, tenantId), eq(webhookSubscriptions.active, true))).orderBy(desc(webhookSubscriptions.id));
        const people = await this.peopleOf(tx, tenantId, [...boards.map((b) => b.row.publishedBy), ...tokenRows.map((t) => t.row.userId), ...hookRows.map((h) => h.createdBy)]);
        const by = (id: number): string => people.get(id)?.label ?? 'alguien que ya no está';
        const goneNote = (id: number, verb: string): string | undefined => (people.get(id)?.active ? undefined : `Quien lo ${verb} ya no está en el equipo: hoy no funciona`);
        for (const { row, name } of boards) {
            const expired = row.expiresAt !== null && isExpired(row.expiresAt, timeZone);
            add(
                {
                    id: String(row.dashboardId),
                    kind: 'public_dashboard',
                    name,
                    detail: `Muestra los números con el acceso de ${by(row.publishedBy)}`,
                    state: expired ? 'expired' : 'open',
                    state_note: expired ? 'El enlace venció: hoy no abre' : null,
                    created_at: row.createdAt.toISOString(),
                    expires_at: row.expiresAt,
                    hint: row.token.slice(-4),
                    href: `/dashboards/${row.dashboardId}`,
                },
                { module: 'public_sharing', note: goneNote(row.publishedBy, 'publicó') },
            );
        }

        // ── Formularios, agendas, tiendas y widgets ──
        const onList = (id: number): string => `De la lista «${byId.get(id)?.name ?? ''}»`;
        for (const f of formRows) {
            const list = byId.get(f.listId);
            if (!list) continue;
            const parsed = formConfigSchema.safeParse(f.config ?? {});
            const asked = parsed.success ? formAskedFieldIds(parsed.data) : new Set<number>();
            add(
                {
                    id: String(f.id),
                    kind: 'form',
                    name: f.name,
                    detail: `${onList(f.listId)} · ${plural(f.submissionsCount, 'respuesta', 'respuestas')}`,
                    fields: (fieldsOf.get(f.listId) ?? []).filter((x) => asked.has(x.id)).map((x) => x.label),
                    last_used_at: f.lastSubmittedAt?.toISOString() ?? null,
                    created_at: f.createdAt.toISOString(),
                    hint: f.token.slice(-4),
                    href: `/lists/${list.slug}/edit?s=formularios&form=${f.id}&g=general`,
                },
                { module: 'forms' },
            );
        }
        const pages = await tx.select().from(bookingPages).where(and(eq(bookingPages.tenantId, tenantId), eq(bookingPages.enabled, true))).orderBy(desc(bookingPages.id));
        for (const p of pages) {
            const list = byId.get(p.listId);
            if (!list) continue;
            add(
                {
                    id: String(p.id),
                    kind: 'booking',
                    name: p.name,
                    detail: `${onList(p.listId)} · ${plural(p.bookingsCount, 'cita', 'citas')}`,
                    last_used_at: p.lastBookedAt?.toISOString() ?? null,
                    created_at: p.createdAt.toISOString(),
                    hint: p.token.slice(-4),
                    href: `/lists/${list.slug}/edit?s=agenda&page=${p.id}`,
                },
                { module: 'booking' },
            );
        }
        for (const s of shopRows) {
            if (!byId.has(s.listId)) continue;
            const used = new Set(Object.values(readShopConfig(s.config).catalog).filter((v): v is number => typeof v === 'number'));
            add(
                {
                    id: String(s.id),
                    kind: 'shop',
                    name: s.name,
                    detail: `Vende los productos de «${byId.get(s.listId)!.name}»${s.customDomain ? ` en ${s.customDomain}` : ''}`,
                    fields: (fieldsOf.get(s.listId) ?? []).filter((x) => used.has(x.id)).map((x) => x.label),
                    created_at: s.createdAt.toISOString(),
                    hint: s.token.slice(-4),
                    href: `/shops/${s.id}`,
                },
                { module: 'shop', note: s.suspendedAt ? 'Está suspendida: hoy no abre' : undefined },
            );
        }
        const widgets = await tx.select().from(contactWidgets).where(and(eq(contactWidgets.tenantId, tenantId), eq(contactWidgets.enabled, true))).orderBy(desc(contactWidgets.id));
        for (const w of widgets) {
            add(
                {
                    id: String(w.id),
                    kind: 'widget',
                    name: w.name,
                    detail: plural(readContactWidgetConfig(w.config).buttons.length, 'botón', 'botones'),
                    created_at: w.createdAt.toISOString(),
                    hint: w.token.slice(-4),
                    href: `/settings/widgets/${w.id}`,
                },
                { module: 'forms' },
            );
        }

        // ── Portal del cliente ── (una lista sirve el portal mientras no lo apague a mano)
        const links = await tx
            .select({
                listId: portalLinks.listId,
                clients: sql<number>`count(DISTINCT ${portalLinks.userId})::int`,
                records: sql<number>`count(DISTINCT ${portalLinks.recordId})::int`,
                last: sql<string | null>`to_char(max(${portalLinks.lastAccessAt}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
            })
            .from(portalLinks)
            .where(eq(portalLinks.tenantId, tenantId))
            .groupBy(portalLinks.listId);
        const linkOf = new Map(links.map((l) => [l.listId, l]));
        for (const list of listRows) {
            const link = linkOf.get(list.id);
            if (list.portalOn === false || (list.portalOn !== true && !link)) continue;
            add(
                {
                    id: String(list.id),
                    kind: 'portal',
                    name: list.name,
                    detail: link ? `${plural(link.clients, 'cliente tiene', 'clientes tienen')} acceso` : 'Nadie tiene acceso todavía',
                    records: link?.records ?? 0,
                    last_used_at: link?.last ?? null,
                    href: `/lists/${list.slug}/edit?s=portal`,
                },
                { module: 'portal' },
            );
        }

        // ── Tokens de la API y apps conectadas ──
        for (const { row, app } of tokenRows) {
            const isApp = row.clientId !== null;
            const expired = !isApp && row.expiresAt !== null && row.expiresAt.getTime() < Date.now();
            const gone = goneNote(row.userId, 'creó');
            add(
                {
                    id: String(row.id),
                    kind: isApp ? 'app' : 'token',
                    name: isApp ? (app ?? row.name) : row.name,
                    detail: `${row.scope === 'write' ? 'Lee y cambia datos' : 'Sólo lee'} con el acceso de ${by(row.userId)}`,
                    state: expired ? 'expired' : 'open',
                    state_note: expired ? 'Venció: hoy no sirve' : null,
                    warning: !expired && !gone && isIdle(row.lastUsedAt ?? row.createdAt) ? idleNote(row.lastUsedAt !== null) : null,
                    last_used_at: row.lastUsedAt?.toISOString() ?? null,
                    created_at: row.createdAt.toISOString(),
                    expires_at: isApp ? null : (row.expiresAt?.toISOString() ?? null),
                    revocable: true,
                },
                { module: 'api', note: gone },
            );
        }

        // ── Webhooks ──
        for (const h of hookRows) {
            const onlyLists = (h.listIds ?? []).flatMap((id) => (byId.has(id) ? [`«${byId.get(id)!.name}»`] : []));
            add(
                {
                    id: String(h.id),
                    kind: 'webhook',
                    name: h.name,
                    detail: `Manda a ${hostOf(h.url)} ${h.listIds?.length ? `lo de ${onlyLists.join(', ') || 'listas que ya no existen'}` : 'lo de todas las listas'}, con el acceso de ${by(h.createdBy)}`,
                    fields: h.events.map((e) => WEBHOOK_EVENT_LABELS[e as WebhookEvent]?.label ?? e),
                    last_used_at: h.lastDeliveryAt?.toISOString() ?? null,
                    created_at: h.createdAt.toISOString(),
                    hint: h.secretHint,
                    href: '/settings?s=api',
                },
                { note: goneNote(h.createdBy, 'creó') },
            );
        }
        const inbound = await tx
            .select({ automationId: automationHooks.automationId, token: automationHooks.token, protectedBy: automationHooks.secretHash, createdAt: automationHooks.createdAt, name: automations.name, listId: automations.listId })
            .from(automationHooks)
            .innerJoin(automations, and(eq(automations.id, automationHooks.automationId), eq(automations.isActive, true)))
            .where(eq(automationHooks.tenantId, tenantId))
            .orderBy(desc(automationHooks.createdAt));
        for (const h of inbound) {
            const list = h.listId === null ? undefined : byId.get(h.listId);
            add(
                {
                    id: String(h.automationId),
                    kind: 'inbound_hook',
                    name: h.name,
                    detail: `${list ? `Automatización de «${list.name}»` : 'Automatización'} · ${h.protectedBy ? 'pide un secreto' : 'sin secreto: basta con conocer la dirección'}`,
                    created_at: h.createdAt.toISOString(),
                    hint: h.token.slice(-4),
                    href: list ? `/lists/${list.slug}/automations/${h.automationId}` : null,
                },
                { module: 'automations' },
            );
        }
        return { items: out, publicContact };
    }

    /** Anula el token o la app conectada de CUALQUIER persona de la empresa. */
    async revokeToken(tenantId: number, actorId: number, id: number): Promise<{ revoked: true }> {
        await this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .update(personalAccessTokens)
                .set({ revokedAt: new Date() })
                .where(and(eq(personalAccessTokens.id, id), eq(personalAccessTokens.tenantId, tenantId), isNull(personalAccessTokens.revokedAt)))
                .returning({ id: personalAccessTokens.id, name: personalAccessTokens.name, prefix: personalAccessTokens.prefix, owner: personalAccessTokens.userId });
            if (!row) throw new NotFoundException({ code: 'token_not_found', message: 'Ese acceso ya no existe o ya estaba anulado', data: { status: 404 } });
            await this.audit.logInTx(tx, {
                tenantId,
                userId: actorId,
                action: 'token.revoke',
                targetType: 'personal_token',
                targetId: row.id,
                targetLabel: row.name,
                meta: { prefix: row.prefix, ...(row.owner !== actorId ? { owner_id: row.owner } : {}) },
            });
        });
        return { revoked: true };
    }

    private async fieldsOf(tx: Tx, tenantId: number, listIds: readonly number[]): Promise<Map<number, FieldRef[]>> {
        const out = new Map<number, FieldRef[]>();
        const ids = [...new Set(listIds)];
        if (ids.length === 0) return out;
        const rows = await tx.select().from(fields).where(and(eq(fields.tenantId, tenantId), inArray(fields.listId, ids))).orderBy(fields.position);
        for (const f of rows) out.set(f.listId, [...(out.get(f.listId) ?? []), f]);
        return out;
    }

    private async recordCounts(tx: Tx, tenantId: number, listIds: readonly number[]): Promise<Map<number, number>> {
        if (listIds.length === 0) return new Map();
        const rows = await tx
            .select({ listId: records.listId, n: sql<number>`count(*)::int` })
            .from(records)
            .where(and(eq(records.tenantId, tenantId), inArray(records.listId, [...listIds]), isNull(records.deletedAt)))
            .groupBy(records.listId);
        return new Map(rows.map((r) => [r.listId, r.n]));
    }

    /** «Ana (Agente)» y si sigue en el equipo. */
    private async peopleOf(tx: Tx, tenantId: number, ids: readonly number[]): Promise<Map<number, { label: string; active: boolean }>> {
        const wanted = [...new Set(ids)];
        if (wanted.length === 0) return new Map();
        const rows = await tx
            .select({ id: users.id, name: users.name, email: users.email, disabledAt: users.disabledAt, role: memberships.role })
            .from(users)
            .leftJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.tenantId, tenantId)))
            .where(inArray(users.id, wanted));
        return new Map(
            rows.map((r) => {
                const role = r.role as Role | null;
                const active = role !== null && role !== 'client' && role !== 'guest' && r.disabledAt === null;
                const name = r.name?.trim() || r.email;
                return [r.id, { label: active ? `${name} (${ACCESS_ROLE_LABELS[role]})` : name, active }];
            }),
        );
    }
}

function idleNote(everUsed: boolean): string {
    return everUsed ? `Sin usarse hace más de ${ACCESS_IDLE_DAYS} días` : `Nunca se usó, y tiene más de ${ACCESS_IDLE_DAYS} días`;
}

function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

/** Sólo el servidor: la ruta de un webhook suele llevar su propio secreto. */
function hostOf(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return 'una dirección que no se entiende';
    }
}
