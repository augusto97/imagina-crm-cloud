import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
    applyMostUsedVisits,
    LAYOUT_HINTS_MAX,
    readLayoutHints,
    type LayoutHints,
    favoritesSchema,
    mergeGuideProgress,
    mostUsedState,
    readMostUsed,
    isEmptySideNav,
    readMobileNavConfig,
    readSideNavConfig,
    parseGuideProgress,
    type FavoriteView,
    type Favorites,
    type GuideProgress,
    type MeUserSummary,
    type MobileNavConfig,
    type MobileNavState,
    type SideNavConfig,
    type SideNavState,
    type MostUsedState,
    type MostUsedVisit,
    type UpdateFavoritesInput,
    type UpdateMostUsedInput,
    type UpdateGuideProgressInput,
    type ThemeMode,
} from '@imagina-base/shared';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/client';
import { lists, memberships, savedViews, tenants } from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { directoryVisible, type DirectoryViewer } from '../tenancy/member-directory';
import { TenantDb } from '../tenancy/tenant-db.service';
import { MeRepository, type MeUserRow } from './me.repository';

/** Tope duro de resultados del search (anti dump masivo de miembros). */
const MAX_SEARCH_LIMIT = 25;
const DEFAULT_SEARCH_LIMIT = 8;

@Injectable()
export class MeService {
    constructor(
        @Inject(DRIZZLE) private readonly db: Db,
        private readonly tenantDb: TenantDb,
        private readonly repo: MeRepository,
        // @Optional: los specs arman MeService a mano (la bitácora es global).
        @Optional() private readonly audit?: AuditService,
    ) {}

    /**
     * Búsqueda de miembros del tenant activo por nombre o email (substring,
     * case-insensitive). Query vacío → [] sin tocar la DB: el endpoint no
     * soporta "todos los users" a propósito.
     */
    async searchUsers(tenantId: number, q: string, rawLimit?: number, viewerRole?: string): Promise<MeUserSummary[]> {
        // C3 — un invitado no recorre el directorio del equipo.
        if (viewerRole === 'guest') return [];
        const needle = q.trim();
        if (needle === '') return [];
        const limit = clampLimit(rawLimit);
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.searchMembers(tx, tenantId, needle, limit),
        );
        return rows.map((r) => toSummary(r));
    }

    /**
     * v0.1.252 — Miembros por ids (hasta 100), en UNA query: los gráficos
     * agrupados por un campo persona mostraban el id («1») en vez del
     * nombre. Los ids que no son miembros simplemente no vuelven.
     */
    async getUsers(tenantId: number, ids: number[], viewer?: DirectoryViewer | string): Promise<MeUserSummary[]> {
        const clean = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
        if (clean.length === 0) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.findMembers(tx, tenantId, clean),
        );
        const who = directoryViewer(viewer);
        return rows.filter((r) => directoryVisible(r, who)).map((r) => toSummary(r, who.role));
    }

    /** Lookup de un miembro del tenant activo por id — 404 si no es miembro. */
    async getUser(tenantId: number, userId: number, viewer?: DirectoryViewer | string): Promise<MeUserSummary> {
        const row = await this.tenantDb.withTenant(tenantId, (tx) =>
            this.repo.findMember(tx, tenantId, userId),
        );
        const who = directoryViewer(viewer);
        if (!row || !directoryVisible(row, who)) {
            throw new NotFoundException({
                code: 'user_not_found',
                message: `El usuario ${userId} no pertenece a esta empresa`,
                data: { status: 404 },
            });
        }
        return toSummary(row, who.role);
    }

    getEmailSignature(userId: number): Promise<string> {
        return this.repo.getSignature(this.db, userId);
    }

    /** v0.1.529 — el tema de la app, el mismo en todos sus dispositivos. */
    async updateTheme(userId: number, theme: ThemeMode): Promise<ThemeMode> {
        await this.repo.setTheme(this.db, userId, theme);
        return theme;
    }

    async updateEmailSignature(userId: number, signature: string): Promise<string> {
        await this.repo.setSignature(this.db, userId, signature);
        return signature;
    }

    /**
     * v0.1.107 — Favoritos del usuario en el workspace activo (listas y
     * dashboards anclados en el menú). Viven en `memberships.settings`
     * (por usuario+tenant); un PATCH parcial reemplaza cada array presente.
     */
    async getFavorites(tenantId: number, userId: number): Promise<Favorites> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1),
        );
        return parseFavorites(row?.settings);
    }

    async favoriteViews(tenantId: number, userId: number): Promise<FavoriteView[]> {
        const ids = (await this.getFavorites(tenantId, userId)).views;
        if (ids.length === 0) return [];
        const rows = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({
                    id: savedViews.id,
                    name: savedViews.name,
                    type: savedViews.type,
                    icon: savedViews.icon,
                    color: savedViews.color,
                    listId: lists.id,
                    listSlug: lists.slug,
                    listName: lists.name,
                })
                .from(savedViews)
                .innerJoin(lists, eq(lists.id, savedViews.listId))
                .where(
                    and(
                        eq(savedViews.tenantId, tenantId),
                        inArray(savedViews.id, ids),
                        or(eq(savedViews.isPrivate, false), eq(savedViews.createdBy, userId)),
                    ),
                ),
        );
        // En el orden en que se anclaron (los borrados no vuelven).
        const byId = new Map(rows.map((r) => [r.id, r]));
        return ids.flatMap((id) => {
            const r = byId.get(id);
            return r
                ? [{ id: r.id, name: r.name, type: r.type, icon: r.icon ?? null, color: r.color ?? null, list_id: r.listId, list_slug: r.listSlug, list_name: r.listName }]
                : [];
        });
    }

    async setFavorites(tenantId: number, userId: number, patch: UpdateFavoritesInput): Promise<Favorites> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1);
            const settings = { ...(row?.settings ?? {}) };
            const merged: Favorites = { ...parseFavorites(settings), ...patch };
            settings.favorites = merged;
            await tx
                .update(memberships)
                .set({ settings, updatedAt: new Date() })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return merged;
        });
    }

    /**
     * Fase 7 — progreso de los recorridos y guías de la persona en esta
     * empresa (`memberships.settings.guides`): qué terminó, qué saltó y si ya
     * se le ofreció el recorrido de bienvenida.
     */
    async getGuideProgress(tenantId: number, userId: number): Promise<GuideProgress> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1),
        );
        return parseGuideProgress((row?.settings as Record<string, unknown> | undefined)?.guides);
    }

    /**
     * PATCH que MEZCLA. Se escribe SÓLO la clave `guides` (`settings || {…}`)
     * con la fila bloqueada: otra pieza que guarda en `settings` a la vez
     * (favoritos, primeros pasos) no se pisa.
     */
    async updateGuideProgress(tenantId: number, userId: number, patch: UpdateGuideProgressInput): Promise<GuideProgress> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1)
                .for('update');
            if (!row) throw new NotFoundException({ code: 'not_found', message: 'No eres miembro de esta empresa', data: { status: 404 } });
            const merged = mergeGuideProgress(parseGuideProgress((row.settings as Record<string, unknown> | null)?.guides), patch);
            await tx
                .update(memberships)
                .set({
                    settings: sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('guides', ${JSON.stringify(merged)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return merged;
        });
    }

    /**
     * v0.1.470 — Las listas en las que la persona ya cerró la tarjeta «Esta
     * lista se puede ver como ficha» (`memberships.settings.layout_hints`).
     */
    async getLayoutHints(tenantId: number, userId: number): Promise<LayoutHints> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1),
        );
        return readLayoutHints((row?.settings as Record<string, unknown> | undefined)?.layout_hints);
    }

    /**
     * Suma una lista a las descartadas. Escribe SÓLO `layout_hints` con la
     * fila bloqueada (otra preferencia que se guarda a la vez no se pisa);
     * quedan las más recientes si se llega al tope.
     */
    async dismissLayoutHint(tenantId: number, userId: number, listId: number): Promise<LayoutHints> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1)
                .for('update');
            if (!row) throw new NotFoundException({ code: 'not_found', message: 'No eres miembro de esta empresa', data: { status: 404 } });
            const current = readLayoutHints((row.settings as Record<string, unknown> | null)?.layout_hints);
            if (current.dismissed_lists.includes(listId)) return current;
            const merged: LayoutHints = { dismissed_lists: [...current.dismissed_lists, listId].slice(-LAYOUT_HINTS_MAX) };
            await tx
                .update(memberships)
                .set({
                    settings: sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('layout_hints', ${JSON.stringify(merged)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return merged;
        });
    }

    /**
     * v0.1.347 — La barra de abajo del celular: la de la persona
     * (`memberships.settings.mobile_nav`) y la predeterminada del equipo
     * (`tenants.settings.mobile_nav`), en una sola lectura.
     */
    async getMobileNav(tenantId: number, userId: number): Promise<MobileNavState> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [m] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1);
            const [t] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            return {
                own: readMobileNavConfig((m?.settings as Record<string, unknown> | null)?.mobile_nav),
                team: readMobileNavConfig((t?.settings as Record<string, unknown> | null)?.mobile_nav),
            };
        });
    }

    /**
     * Guarda (o borra, con null) la barra de la persona. Se escribe SÓLO la
     * clave `mobile_nav`: favoritos, recorridos o la capacidad que otra pieza
     * guarde a la vez en `settings` no se pisan.
     */
    async setMobileNav(tenantId: number, userId: number, config: MobileNavConfig | null): Promise<MobileNavState> {
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(memberships)
                .set({
                    settings:
                        config === null
                            ? sql`coalesce(${memberships.settings}, '{}'::jsonb) - 'mobile_nav'`
                            : sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('mobile_nav', ${JSON.stringify(config)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId))),
        );
        return this.getMobileNav(tenantId, userId);
    }

    // ── v0.1.528 — el menú lateral del computador ───────────────────────

    /** El menú de la persona y el de la empresa, en una sola lectura. */
    async getSideNav(tenantId: number, userId: number): Promise<SideNavState> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [m] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1);
            const [t] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
            return {
                own: readSideNavConfig((m?.settings as Record<string, unknown> | null)?.side_nav),
                team: readSideNavConfig((t?.settings as Record<string, unknown> | null)?.side_nav),
            };
        });
    }

    /** Guarda el de la persona; null (o uno que no cambia nada) vuelve al de la empresa. */
    async setSideNav(tenantId: number, userId: number, config: SideNavConfig | null): Promise<SideNavState> {
        const value = config === null || isEmptySideNav(config) ? null : config;
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(memberships)
                .set({
                    settings:
                        value === null
                            ? sql`coalesce(${memberships.settings}, '{}'::jsonb) - 'side_nav'`
                            : sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('side_nav', ${JSON.stringify(value)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId))),
        );
        return this.getSideNav(tenantId, userId);
    }

    /** El de la empresa (sólo el admin; lo chequea el controller). Queda en la bitácora. */
    async setTeamSideNav(tenantId: number, userId: number, actorId: number | null, config: SideNavConfig | null): Promise<SideNavState> {
        const value = config === null || isEmptySideNav(config) ? null : config;
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(tenants)
                .set({
                    settings:
                        value === null
                            ? sql`coalesce(${tenants.settings}, '{}'::jsonb) - 'side_nav'`
                            : sql`coalesce(${tenants.settings}, '{}'::jsonb) || jsonb_build_object('side_nav', ${JSON.stringify(value)}::jsonb)`,
                })
                .where(eq(tenants.id, tenantId)),
        );
        await this.audit?.log({
            tenantId,
            userId: actorId,
            action: 'workspace.side_nav_change',
            targetType: 'workspace',
            targetLabel: '',
            meta: value
                ? { added: value.added, hidden: value.hidden, links: value.links.map((l) => l.label), start: value.start }
                : { cleared: true },
        });
        return this.getSideNav(tenantId, userId);
    }

    // ── v0.1.385 — «Más usadas» del menú de Listas ──────────────────────

    /**
     * Las listas y tableros que la persona usa de verdad (frecuencia con
     * caducidad, ver `most-used.ts` en shared), ya ordenadas. Viven en
     * `memberships.settings.most_used`, por persona y empresa.
     */
    async getMostUsed(tenantId: number, userId: number, now = Date.now()): Promise<MostUsedState> {
        const [row] = await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1),
        );
        return mostUsedState(readMostUsed((row?.settings as Record<string, unknown> | null)?.most_used), now);
    }

    /**
     * Anota visitas (llegan juntas desde el navegador cada pocos minutos).
     * Con la fila bloqueada y escribiendo SÓLO la clave `most_used`: lo que
     * otra pieza guarde a la vez en `settings` no se pisa, y dos dispositivos
     * que mandan a la vez no se pisan entre sí. Apagada, no se anota nada.
     */
    async recordMostUsedVisits(tenantId: number, userId: number, visits: readonly MostUsedVisit[], now = Date.now()): Promise<MostUsedState> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1)
                .for('update');
            if (!row) throw new NotFoundException({ code: 'not_found', message: 'No eres miembro de esta empresa', data: { status: 404 } });
            const store = readMostUsed((row.settings as Record<string, unknown> | null)?.most_used);
            if (!store.enabled) return mostUsedState(store, now);
            const next = applyMostUsedVisits(store, visits, now);
            await tx
                .update(memberships)
                .set({
                    settings: sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('most_used', ${JSON.stringify(next)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return mostUsedState(next, now);
        });
    }

    /** Encender, apagar o empezar de cero. Apagar NO borra lo contado. */
    async updateMostUsed(tenantId: number, userId: number, patch: UpdateMostUsedInput, now = Date.now()): Promise<MostUsedState> {
        return this.tenantDb.withTenant(tenantId, async (tx) => {
            const [row] = await tx
                .select({ settings: memberships.settings })
                .from(memberships)
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
                .limit(1)
                .for('update');
            if (!row) throw new NotFoundException({ code: 'not_found', message: 'No eres miembro de esta empresa', data: { status: 404 } });
            const store = readMostUsed((row.settings as Record<string, unknown> | null)?.most_used);
            const next = {
                enabled: patch.enabled ?? store.enabled,
                items: patch.reset === true ? {} : store.items,
            };
            await tx
                .update(memberships)
                .set({
                    settings: sql`coalesce(${memberships.settings}, '{}'::jsonb) || jsonb_build_object('most_used', ${JSON.stringify(next)}::jsonb)`,
                    updatedAt: new Date(),
                })
                .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
            return mostUsedState(next, now);
        });
    }

    /**
     * La barra predeterminada del equipo (sólo el admin; lo chequea el
     * controller). Vale para quien no eligió la suya. Queda en la bitácora.
     */
    async setTeamMobileNav(tenantId: number, userId: number, actorId: number | null, config: MobileNavConfig | null): Promise<MobileNavState> {
        await this.tenantDb.withTenant(tenantId, (tx) =>
            tx
                .update(tenants)
                .set({
                    settings:
                        config === null
                            ? sql`coalesce(${tenants.settings}, '{}'::jsonb) - 'mobile_nav'`
                            : sql`coalesce(${tenants.settings}, '{}'::jsonb) || jsonb_build_object('mobile_nav', ${JSON.stringify(config)}::jsonb)`,
                })
                .where(eq(tenants.id, tenantId)),
        );
        await this.audit?.log({
            tenantId,
            userId: actorId,
            action: 'workspace.mobile_nav_change',
            targetType: 'workspace',
            targetLabel: config ? config.items.join(', ') : '',
            meta: config ? { items: config.items, labels: config.labels } : { cleared: true },
        });
        return this.getMobileNav(tenantId, userId);
    }
}

function parseFavorites(settings: Record<string, unknown> | undefined | null): Favorites {
    const parsed = favoritesSchema.safeParse((settings as Record<string, unknown> | undefined)?.favorites ?? {});
    return parsed.success ? parsed.data : favoritesSchema.parse({});
}

function directoryViewer(v: DirectoryViewer | string | undefined): DirectoryViewer {
    return typeof v === 'string' ? { role: v } : (v ?? {});
}

/** login = email y display_name = name (shape del picker heredado del plugin). */
function toSummary(row: MeUserRow, viewerRole?: string): MeUserSummary {
    return {
        id: row.id,
        // C3 — a un invitado le llegan los nombres, nunca los correos del equipo.
        login: viewerRole === 'guest' ? '' : row.email,
        display_name: row.name,
        avatar_url: '',
        ...(row.role === 'guest' ? { is_guest: true } : {}),
    };
}

function clampLimit(raw?: number): number {
    if (raw === undefined || Number.isNaN(raw)) return DEFAULT_SEARCH_LIMIT;
    return Math.min(Math.max(Math.trunc(raw), 1), MAX_SEARCH_LIMIT);
}
