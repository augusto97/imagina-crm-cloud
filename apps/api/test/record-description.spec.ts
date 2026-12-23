import { richDocVersion, sanitizeRichDoc, type RichDoc } from '@imagina-base/shared';
import { attachments, memberships, mentions, users } from '../src/db/schema';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityRepository } from '../src/activity/activity.repository';
import { ActivityService } from '../src/activity/activity.service';
import { AutomationDispatcher } from '../src/automations/automation-dispatcher.service';
import { fields, lists, records, tenants } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { AggregateService } from '../src/aggregate/aggregate.service';
import { RecordsGroupedService } from '../src/records/records-grouped.service';
import { RecordsRepository } from '../src/records/records.repository';
import { RecordsService, type Actor } from '../src/records/records.service';
import { RelationsRepository } from '../src/records/relations.repository';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

const rt = new RealtimeService();
const admin: Actor = { userId: 1, role: 'admin' };
const viewer: Actor = { userId: 2, role: 'viewer' };

const doc = (text: string): RichDoc => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('Descripción del registro (v0.1.133)', () => {
    let pg: TestPg;
    let recs: RecordsService;
    let lists_: ListsService;
    let fields_: FieldsService;
    let activity_: ActivityService;
    let tenantId: number;
    let titleKey: string;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        lists_ = new ListsService(tenantDb, new ListsRepository(), rt);
        fields_ = new FieldsService(tenantDb, new FieldsRepository(), lists_, rt);
        activity_ = new ActivityService(tenantDb, new ActivityRepository(), lists_);
        recs = new RecordsService(
            tenantDb,
            new RecordsRepository(),
            lists_,
            fields_,
            rt,
            activity_,
            new AutomationDispatcher(),
            new RelationsRepository(),
        );
        const [t] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME' }).returning();
        tenantId = t!.id;
    });

    afterAll(async () => {
        await pg?.stop();
    });

    beforeEach(async () => {
        await withTenant(pg.db, tenantId, async (tx) => {
            await tx.delete(records).where(eq(records.tenantId, tenantId));
            await tx.delete(fields).where(eq(fields.tenantId, tenantId));
            await tx.delete(lists).where(eq(lists.tenantId, tenantId));
        });
        await lists_.create(tenantId, { name: 'Tareas' });
        const f = await fields_.create(tenantId, 'tareas', {
            label: 'Título',
            type: 'text',
            slug: 'titulo',
        });
        titleKey = `f${f.id}`;
    });

    const create = () => recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Mudanza' } });

    it('actividad: la descripción deja UNA entrada legible {from,to} y el autoguardado se junta', async () => {
        const rec = await create();
        const descEntries = async () =>
            (await activity_.list(tenantId, 'tareas', { recordId: rec.id })).data.filter((a) => 'description' in a.diff);

        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('Hola') });
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('Hola mundo') });
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('Hola mundo, plan') });
        let entries = await descEntries();
        // Tres autoguardados de la misma persona = una sola entrada.
        expect(entries).toHaveLength(1);
        expect(entries[0]!.diff.description).toEqual({ from: '', to: 'Hola mundo, plan' });

        // Otra persona: entrada propia, con lo que había antes.
        await recs.updateDescription(tenantId, { userId: 3, role: 'admin' }, 'tareas', rec.id, { description: doc('Otro texto') });
        entries = await descEntries();
        expect(entries).toHaveLength(2);
        expect(entries[0]!.diff.description).toEqual({ from: 'Hola mundo, plan', to: 'Otro texto' });

        // Pasada la ventana (o si otra cosa quedó en el medio), se suma otra.
        await withTenant(pg.db, tenantId, (tx) =>
            tx.execute(sql`update activity set created_at = now() - interval '11 minutes' where record_id = ${rec.id}`),
        );
        await recs.updateDescription(tenantId, { userId: 3, role: 'admin' }, 'tareas', rec.id, { description: doc('Otro texto final') });
        entries = await descEntries();
        expect(entries).toHaveLength(3);
        // El documento entero nunca va a la bitácora: sólo un resumen corto.
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('x'.repeat(400)) });
        const last = (await descEntries())[0]!.diff.description as { to: string };
        expect(last.to.length).toBeLessThanOrEqual(121);
    });

    it('round-trip: se guarda, se lee, y el listado sólo dice que existe', async () => {
        const rec = await create();
        // Recién creado no tiene descripción.
        expect(await recs.getDescription(tenantId, admin, 'tareas', rec.id)).toBeNull();

        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, {
            description: doc('Plan de la mudanza'),
        });
        const stored = await recs.getDescription(tenantId, admin, 'tareas', rec.id);
        expect(stored?.content?.[0]?.content?.[0]?.text).toBe('Plan de la mudanza');

        // El LISTADO no arrastra el documento: sólo el indicador.
        const page = await recs.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc' });
        const row = page.data.find((r) => r.id === rec.id)!;
        expect(row.has_description).toBe(true);
        expect((row as unknown as Record<string, unknown>).description).toBeUndefined();

        // `null` borra y el indicador vuelve a false.
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: null });
        expect(await recs.getDescription(tenantId, admin, 'tareas', rec.id)).toBeNull();
        const page2 = await recs.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc' });
        expect(page2.data.find((r) => r.id === rec.id)!.has_description).toBe(false);
    });

    it('v0.1.525: si otra persona la cambió mientras se editaba, responde 409 y no pisa su texto', async () => {
        const rec = await create();
        const ana: Actor = { userId: 3, role: 'admin' };
        const read = () => recs.getDescription(tenantId, admin, 'tareas', rec.id);
        const text = async () => (await read())?.content?.[0]?.content?.[0]?.text;

        // Los dos abren la ficha vacía; Ana guarda primero.
        const seen = richDocVersion(await read());
        await recs.updateDescription(tenantId, ana, 'tareas', rec.id, { description: doc('Lo de Ana'), base_version: seen });
        await expect(
            recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('Lo mío'), base_version: seen }),
        ).rejects.toMatchObject({ status: 409, response: { code: 'description_conflict' } });
        expect(await text()).toBe('Lo de Ana');

        // Con la versión que se vio después (quedarme con la mía), se guarda.
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: doc('Lo mío'), base_version: richDocVersion(await read()) });
        expect(await text()).toBe('Lo mío');

        // Autoguardados seguidos: la versión de la respuesta sirve para el siguiente
        // (la base devuelve las claves en otro orden: la huella no depende de él).
        const rich: RichDoc = {
            type: 'doc',
            content: [{ type: 'heading', attrs: { level: 2, textAlign: null }, content: [{ type: 'text', text: 'Plan', marks: [{ type: 'bold' }] }] }],
        };
        const saved = await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: rich, base_version: richDocVersion(await read()) });
        expect(richDocVersion(JSON.parse(JSON.stringify(saved)) as RichDoc)).toBe(richDocVersion(await read()));
        // Guardar lo mismo que ya está no es un conflicto, aunque la versión sea vieja.
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, { description: rich, base_version: seen });
        // Sin versión (integraciones), se guarda como siempre.
        await recs.updateDescription(tenantId, ana, 'tareas', rec.id, { description: null });
        expect(await read()).toBeNull();
    });

    it('la búsqueda encuentra lo escrito en la descripción (v0.1.188), plana y agrupada', async () => {
        // Regresión del reporte "el buscador no busca en la descripción": el
        // texto vivía sólo en el árbol ProseMirror y el ILIKE miraba los
        // campos. Ahora `description_text` (columna generada) entra en el OR.
        const conDesc = await create();
        const sinDesc = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Compras' } });
        await recs.updateDescription(tenantId, admin, 'tareas', conDesc.id, {
            description: {
                type: 'doc',
                content: [
                    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Checklist' }] },
                    {
                        type: 'columnsBlock',
                        content: [{
                            type: 'column',
                            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Llamar al proveedor de zanahorias' }] }],
                        }],
                    },
                ],
            } as unknown as RichDoc,
        });

        // Plana: match por el cuerpo (anidado en columnas), no por el título.
        const hit = await recs.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc', search: 'ZANAHORIA' });
        expect(hit.data.map((r) => r.id)).toEqual([conDesc.id]);
        // El título sigue buscándose como siempre.
        const byTitle = await recs.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc', search: 'compras' });
        expect(byTitle.data.map((r) => r.id)).toEqual([sinDesc.id]);
        // Borrar la descripción la saca de la búsqueda (la columna generada sigue al jsonb).
        await recs.updateDescription(tenantId, admin, 'tareas', conDesc.id, { description: null });
        const gone = await recs.list(tenantId, admin, 'tareas', { limit: 50, sort_dir: 'asc', search: 'zanahoria' });
        expect(gone.data).toHaveLength(0);

        // Agrupada: la búsqueda se compone como filter tree → buckets y filas.
        await recs.updateDescription(tenantId, admin, 'tareas', conDesc.id, { description: doc('zanahorias otra vez') });
        const estado = await fields_.create(tenantId, 'tareas', {
            label: 'Estado',
            type: 'select',
            slug: 'estado',
            config: { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
        });
        await recs.update(tenantId, admin, 'tareas', conDesc.id, { data: { [`f${estado.id}`]: 'a' } });
        await recs.update(tenantId, admin, 'tareas', sinDesc.id, { data: { [`f${estado.id}`]: 'b' } });
        const grouped = new RecordsGroupedService(recs, new AggregateService(new TenantDb(pg.db), lists_, fields_), lists_, fields_);
        const bundle = (await grouped.groupedBundle(tenantId, admin, 'tareas', {
            groupBy: estado.id,
            expanded: ['a', 'b'],
            search: 'zanahoria',
            perPage: 50,
            aggregateFieldIds: [],
        })) as { buckets: Array<{ value: string | null; count: number }>; expanded: Record<string, { records: { data: Array<{ id: number }> } }> };
        expect(bundle.buckets).toEqual([{ value: 'a', count: 1 }]);
        expect(bundle.expanded.a?.records.data.map((r) => r.id)).toEqual([conDesc.id]);
        // v0.1.224 — un grupo pedido que la búsqueda dejó sin filas ya no se
        // calcula (costaba dos consultas para devolver nada).
        expect(bundle.expanded.b).toBeUndefined();
    });

    it('vista agrupada por multi_select (v0.1.190): un grupo por COMBINACIÓN con sus filas, sin duplicar', async () => {
        // Regresión del reporte: los grupos venían con contador pero SIN
        // filas (el `eq` del grupo comparaba la cadena JSON contra los
        // elementos). Y la v0.1.189 (un grupo por opción) duplicaba registros
        // — el usuario mostró que ClickUp agrupa por la combinación exacta.
        const tags = await fields_.create(tenantId, 'tareas', {
            label: 'Etiquetas',
            type: 'multi_select',
            slug: 'etiquetas',
            config: { options: [{ value: 'vip', label: 'VIP' }, { value: 'promo', label: 'Promo' }] },
        });
        const k = `f${tags.id}`;
        const ambos = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Ambos', [k]: ['vip', 'promo'] } });
        const ambosAlReves = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Ambos 2', [k]: ['promo', 'vip'] } });
        const soloVip = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Solo VIP', [k]: ['vip'] } });
        const ninguna = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Ninguna' } });
        const grouped = new RecordsGroupedService(recs, new AggregateService(new TenantDb(pg.db), lists_, fields_), lists_, fields_);
        const bundle = (await grouped.groupedBundle(tenantId, admin, 'tareas', {
            groupBy: tags.id,
            expanded: ['["promo", "vip"]', '["vip"]', '__null__'],
            perPage: 50,
            aggregateFieldIds: [],
        })) as {
            buckets: Array<{ value: string | null; count: number }>;
            meta: { total_groups: number; total_records: number };
            expanded: Record<string, { records: { data: Array<{ id: number }>; meta: { total: number } } }>;
        };
        // Un grupo por combinación EXACTA, clave normalizada (set ordenado).
        // v0.1.286 — en el orden del CATÁLOGO (vip es la 1ª opción, promo la
        // 2ª): primero «VIP», después «VIP + Promo»; «(sin valor)» al final.
        expect(bundle.buckets).toEqual([
            { value: '["vip"]', count: 1 },
            { value: '["promo", "vip"]', count: 2 },
            { value: null, count: 1 },
        ]);
        // Las filas del grupo son las que tienen exactamente ese conjunto —
        // "Solo VIP" NO aparece en el grupo de dos opciones y nadie se repite.
        expect(bundle.expanded['["promo", "vip"]']?.records.data.map((r) => r.id).sort()).toEqual([ambos.id, ambosAlReves.id].sort());
        expect(bundle.expanded['["vip"]']?.records.data.map((r) => r.id)).toEqual([soloVip.id]);
        expect(bundle.expanded.__null__?.records.data.map((r) => r.id)).toEqual([ninguna.id]);
        expect(bundle.meta.total_records).toBe(4);
        expect(bundle.meta.total_groups).toBe(3);
    });

    it('bundle en UNA vuelta (v0.1.224): todos los grupos abiertos salvo los cerrados, también multi_select', async () => {
        // Antes el front pedía los grupos y, con otra request, las filas de los
        // abiertos: al buscar, los grupos nuevos se veían vacíos entre medio.
        const tags = await fields_.create(tenantId, 'tareas', {
            label: 'Etiquetas',
            type: 'multi_select',
            slug: 'etiquetas',
            config: { options: [{ value: 'vip', label: 'VIP' }, { value: 'promo', label: 'Promo' }] },
        });
        const k = `f${tags.id}`;
        const ambos = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Ambos', [k]: ['vip', 'promo'] } });
        const soloVip = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Solo VIP', [k]: ['vip'] } });
        const ninguna = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Ninguna' } });
        // Vaciado: queda `null` JSON. Cae en "(Sin valor)" y tiene que VERSE ahí.
        const vaciada = await recs.create(tenantId, admin, 'tareas', { data: { [titleKey]: 'Vaciada', [k]: ['promo'] } });
        await recs.update(tenantId, admin, 'tareas', vaciada.id, { data: { [k]: [] } });
        const grouped = new RecordsGroupedService(recs, new AggregateService(new TenantDb(pg.db), lists_, fields_), lists_, fields_);
        type Bundle = {
            buckets: Array<{ value: string | null; count: number }>;
            expanded: Record<string, { records: { data: Array<{ id: number }> }; aggregates?: unknown }>;
        };
        const all = (await grouped.groupedBundle(tenantId, admin, 'tareas', {
            groupBy: tags.id,
            expanded: [],
            expandAll: true,
            // La clave de un grupo multi_select es un JSON CON COMAS: por eso
            // viaja como lista JSON y no separada por comas.
            collapsed: ['__null__'],
            perPage: 50,
            aggregateFieldIds: [titleKey.slice(1)].map(Number),
        })) as Bundle;
        expect(Object.keys(all.expanded).sort()).toEqual(['["promo", "vip"]', '["vip"]']);
        const nulls = (await grouped.groupedBundle(tenantId, admin, 'tareas', {
            groupBy: tags.id,
            expanded: ['__null__'],
            perPage: 50,
            aggregateFieldIds: [],
        })) as Bundle;
        expect(nulls.buckets.find((b) => b.value === null)?.count).toBe(2);
        expect(nulls.expanded.__null__?.records.data.map((r) => r.id).sort()).toEqual([ninguna.id, vaciada.id].sort());
        expect(all.expanded['["promo", "vip"]']?.records.data.map((r) => r.id)).toEqual([ambos.id]);
        expect(all.expanded['["vip"]']?.records.data.map((r) => r.id)).toEqual([soloVip.id]);
        expect(all.expanded['["vip"]']?.aggregates).toBeDefined();

        // Con búsqueda: sólo se arman los grupos que existen en ESA consulta.
        const hit = (await grouped.groupedBundle(tenantId, admin, 'tareas', {
            groupBy: tags.id,
            expanded: [],
            expandAll: true,
            collapsed: [],
            search: 'solo',
            perPage: 50,
            aggregateFieldIds: [],
        })) as Bundle;
        expect(hit.buckets).toEqual([{ value: '["vip"]', count: 1 }]);
        expect(Object.keys(hit.expanded)).toEqual(['["vip"]']);
    });

    it('lo que se persiste pasa por la whitelist (nada de `javascript:` ni nodos raros)', async () => {
        const rec = await create();
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, {
            description: {
                type: 'doc',
                content: [
                    { type: 'script', content: [{ type: 'text', text: 'alert(1)' }] },
                    {
                        type: 'paragraph',
                        content: [
                            {
                                type: 'text',
                                text: 'click',
                                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                            },
                            {
                                type: 'text',
                                text: ' ok',
                                marks: [{ type: 'link', attrs: { href: 'https://imagina.com' } }],
                            },
                        ],
                    },
                ],
            } as RichDoc,
        });

        const stored = await recs.getDescription(tenantId, admin, 'tareas', rec.id);
        // El nodo desconocido no existe y la marca con esquema peligroso se cayó.
        expect(stored?.content).toHaveLength(1);
        const [malo, bueno] = stored!.content![0]!.content!;
        expect(malo?.marks).toBeUndefined();
        expect(bueno?.marks?.[0]?.attrs?.href).toBe('https://imagina.com');

        // Y en la fila cruda tampoco quedó nada del nodo `script`.
        const [raw] = await withTenant(pg.db, tenantId, (tx) =>
            tx.select({ d: records.description }).from(records).where(eq(records.id, rec.id)),
        );
        expect(JSON.stringify(raw?.d)).not.toContain('script');
    });

    it('editar la descripción exige permiso de EDICIÓN sobre la fila', async () => {
        const rec = await create();
        // El rol viewer no edita: el registro "no existe" para esa mutación.
        await expect(
            recs.updateDescription(tenantId, viewer, 'tareas', rec.id, { description: doc('hola') }),
        ).rejects.toThrow();
        expect(await recs.getDescription(tenantId, admin, 'tareas', rec.id)).toBeNull();
    });

    it('sanitizeRichDoc: un documento vacío es null (el indicador no miente)', () => {
        expect(sanitizeRichDoc({ type: 'doc', content: [{ type: 'paragraph' }] })).toBeNull();
        expect(sanitizeRichDoc({ type: 'paragraph' })).toBeNull();
        expect(sanitizeRichDoc(doc('   '))).toBeNull();
        expect(sanitizeRichDoc(doc('x'))).not.toBeNull();
    });
    // --- Bloques "vivos" (v0.1.134) -----------------------------------------

    it('una mención en la descripción crea la notificación del mencionado', async () => {
        // OJO: el autor tiene que ser un usuario DISTINTO de los mencionados —
        // si no, el primer id de la secuencia coincide con el del actor y la
        // regla de "no auto-mención" se lleva puesta la aserción.
        const [author] = await pg.db
            .insert(users)
            .values({ email: 'author@acme.test', passwordHash: 'x', name: 'Autor' })
            .returning();
        const boss: Actor = { userId: author!.id, role: 'admin' };
        // Dos miembros del workspace + un tercero AJENO (no debe notificarse).
        const [alice] = await pg.db
            .insert(users)
            .values({ email: 'alice@acme.test', passwordHash: 'x', name: 'Alice' })
            .returning();
        const [extern] = await pg.db
            .insert(users)
            .values({ email: 'extern@otra.test', passwordHash: 'x', name: 'Extern' })
            .returning();
        await pg.db.insert(memberships).values({ tenantId, userId: alice!.id, role: 'agent' });

        const rec = await create();
        const withMentions = (): RichDoc => ({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Ojo ' },
                        { type: 'mentionUser', attrs: { id: alice!.id, label: 'Alice' } },
                        { type: 'text', text: ' y ' },
                        { type: 'mentionUser', attrs: { id: extern!.id, label: 'Extern' } },
                        // Auto-mención: no se notifica a uno mismo.
                        { type: 'mentionUser', attrs: { id: boss.userId, label: 'Yo' } },
                    ],
                },
            ],
        });
        await recs.updateDescription(tenantId, boss, 'tareas', rec.id, {
            description: withMentions(),
        });

        const rows = await withTenant(pg.db, tenantId, (tx) =>
            tx.select().from(mentions).where(eq(mentions.recordId, rec.id)),
        );
        expect(rows.map((r) => r.mentionedUserId)).toEqual([alice!.id]);
        expect(rows[0]!.source).toBe('description');
        expect(rows[0]!.commentId).toBeNull();

        // Sacar la mención del documento la saca también de la campana.
        await recs.updateDescription(tenantId, boss, 'tareas', rec.id, { description: doc('sin nadie') });
        const after = await withTenant(pg.db, tenantId, (tx) =>
            tx.select().from(mentions).where(eq(mentions.recordId, rec.id)),
        );
        expect(after).toHaveLength(0);
    });

    it('los bloques de archivo e imagen conservan su referencia; sin ella se descartan', async () => {
        const rec = await create();
        // Los adjuntos tienen que existir en la empresa (SEC: no se referencia un id cualquiera).
        const [img, pdf] = await withTenant(pg.db, tenantId, (tx) =>
            tx
                .insert(attachments)
                .values(['plano.png', 'contrato.pdf'].map((filename) => ({ tenantId, filename, mime: 'application/octet-stream', sizeBytes: 1, storageKey: `t${tenantId}/${filename}` })))
                .returning(),
        );
        await expect(
            recs.updateDescription(tenantId, admin, 'tareas', rec.id, {
                description: { type: 'doc', content: [{ type: 'fileBlock', attrs: { fileId: 99999999, name: 'x' } }] } as RichDoc,
            }),
        ).rejects.toMatchObject({ response: { code: 'file_not_attachable' } });
        await recs.updateDescription(tenantId, admin, 'tareas', rec.id, {
            description: {
                type: 'doc',
                content: [
                    { type: 'imageBlock', attrs: { fileId: img!.id, alt: 'Plano' } },
                    { type: 'fileBlock', attrs: { fileId: pdf!.id, name: 'contrato.pdf', size: 2048 } },
                    // Sin fileId ni src: no hay nada que resolver → fuera.
                    { type: 'imageBlock', attrs: { alt: 'huérfana' } },
                    // Una URL externa con esquema peligroso tampoco sobrevive.
                    { type: 'imageBlock', attrs: { src: 'javascript:alert(1)' } },
                ],
            } as RichDoc,
        });
        const stored = await recs.getDescription(tenantId, admin, 'tareas', rec.id);
        expect(stored?.content).toHaveLength(2);
        expect(stored?.content?.[0]).toMatchObject({ type: 'imageBlock', attrs: { fileId: img!.id } });
        expect(stored?.content?.[1]).toMatchObject({ type: 'fileBlock', attrs: { fileId: pdf!.id } });
    });
});
