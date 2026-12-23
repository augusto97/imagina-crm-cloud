import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fields, lists, memberships, records, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { FieldsRepository } from '../src/fields/fields.repository';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { startPostgres, type TestPg } from './helpers/containers';

/** Realtime no-op para tests unitarios (sin servidor socket → no emite). */
const rt = new RealtimeService();

describe('FieldsService (Postgres real + RLS)', () => {
    let pg: TestPg;
    let listsService: ListsService;
    let service: FieldsService;
    let tenantA: number;
    let tenantB: number;
    let listA: number;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        service = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);

        const [ta] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME' }).returning();
        const [tb] = await pg.db.insert(tenants).values({ slug: 'globex', name: 'Globex' }).returning();
        tenantA = ta!.id;
        tenantB = tb!.id;
    });

    afterAll(async () => {
        await pg?.stop();
    });

    beforeEach(async () => {
        for (const t of [tenantA, tenantB]) {
            await withTenant(pg.db, t, async (tx) => {
                await tx.delete(records).where(eq(records.tenantId, t));
                await tx.delete(fields).where(eq(fields.tenantId, t));
                await tx.delete(lists).where(eq(lists.tenantId, t));
            });
        }
        const l = await listsService.create(tenantA, { name: 'Clientes' });
        listA = l.id;
    });

    it('create genera slug del label, asigna tipo y posición incremental', async () => {
        const nombre = await service.create(tenantA, 'clientes', { label: 'Nombre', type: 'text' });
        expect(nombre).toMatchObject({ slug: 'nombre', type: 'text', position: 0, list_id: listA });

        const monto = await service.create(tenantA, 'clientes', { label: 'Monto', type: 'currency' });
        expect(monto.position).toBe(1);
    });

    it('config se valida contra el schema del tipo y se normaliza', async () => {
        const estado = await service.create(tenantA, 'clientes', {
            label: 'Estado',
            type: 'select',
            config: { options: [{ value: 'activo', label: 'Activo', color: 'green' }] },
        });
        expect(estado.config).toEqual({
            options: [{ value: 'activo', label: 'Activo', color: 'green' }],
        });

        // currency inyecta el default de moneda.
        const precio = await service.create(tenantA, 'clientes', { label: 'Precio', type: 'currency' });
        expect(precio.config).toMatchObject({ currency: 'USD' });
    });

    it('agregar una opción al vuelo (el «Crear» del selector): se suma una vez y sólo a selects (v0.1.214)', async () => {
        const estado = await service.create(tenantA, 'clientes', {
            label: 'Estado',
            type: 'multi_select',
            config: { options: [{ value: 'activo', label: 'Activo' }] },
        });
        const next = await service.appendOption(tenantA, 'clientes', String(estado.id), { value: ' Oferta Verano ', color: '#ff0000' });
        expect((next.config as { options: unknown[] }).options).toEqual([
            { value: 'activo', label: 'Activo' },
            { value: 'Oferta Verano', label: 'Oferta Verano', color: '#ff0000' },
        ]);
        // Repetirla no la duplica.
        const same = await service.appendOption(tenantA, 'clientes', 'estado', { value: 'Oferta Verano' });
        expect((same.config as { options: unknown[] }).options).toHaveLength(2);
        const nombre = await service.create(tenantA, 'clientes', { label: 'Nombre', type: 'text' });
        // v0.1.525 — varias personas creando opciones a la vez: quedan todas
        // (cada una guardaba la lista que había leído y pisaba a las demás).
        const many = Array.from({ length: 8 }, (_, i) => `Nueva ${i}`);
        await Promise.all(many.map((value) => service.appendOption(tenantA, 'clientes', String(estado.id), { value })));
        const after = await service.get(tenantA, 'clientes', String(estado.id));
        const labels = (after.config as { options: Array<{ label: string }> }).options.map((o) => o.label);
        expect(labels).toEqual(expect.arrayContaining(many));
        expect(labels).toHaveLength(new Set(labels).size);

        await expect(service.appendOption(tenantA, 'clientes', String(nombre.id), { value: 'x' })).rejects.toThrow(/selección/);
        // Otra empresa no la alcanza.
        await expect(service.appendOption(tenantB, 'clientes', String(estado.id), { value: 'x' })).rejects.toThrow();
    });

    it('config inválida para el tipo → 400', async () => {
        await expect(
            service.create(tenantA, 'clientes', {
                label: 'Malo',
                type: 'select',
                config: { options: 'no-es-array' },
            }),
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('slug de campo único POR LISTA (no global): colisión → sufijo _2', async () => {
        const a = await service.create(tenantA, 'clientes', { label: 'Tel', type: 'text' });
        const b = await service.create(tenantA, 'clientes', { label: 'Tel', type: 'text' });
        expect([a.slug, b.slug]).toEqual(['tel', 'tel_2']);

        // El mismo slug convive en OTRA lista del mismo tenant.
        const otra = await listsService.create(tenantA, { name: 'Proveedores' });
        const c = await service.create(tenantA, String(otra.id), { label: 'Tel', type: 'text' });
        expect(c.slug).toBe('tel');
    });

    it('slug explícito duplicado en la lista → 409', async () => {
        await service.create(tenantA, 'clientes', { label: 'A', type: 'text', slug: 'compartido' });
        await expect(
            service.create(tenantA, 'clientes', { label: 'B', type: 'text', slug: 'compartido' }),
        ).rejects.toBeInstanceOf(ConflictException);
    });

    it('list, get por id y por slug', async () => {
        const f = await service.create(tenantA, 'clientes', { label: 'Email', type: 'email' });
        expect((await service.list(tenantA, 'clientes')).map((x) => x.slug)).toEqual(['email']);
        expect((await service.get(tenantA, 'clientes', String(f.id))).id).toBe(f.id);
        expect((await service.get(tenantA, 'clientes', 'email')).id).toBe(f.id);
    });

    it('update renombra, cambia config y togglea is_indexed (el tipo es inmutable)', async () => {
        await service.create(tenantA, 'clientes', { label: 'Score', type: 'number' });
        const updated = await service.update(tenantA, 'clientes', 'score', {
            label: 'Puntaje',
            slug: 'puntaje',
            config: { min: 0, max: 100 },
            is_indexed: true,
        });
        expect(updated).toMatchObject({
            label: 'Puntaje',
            slug: 'puntaje',
            type: 'number',
            is_indexed: true,
        });
        expect(updated.config).toEqual({ min: 0, max: 100 });
    });

    it('reorder reordena por posición y valida ids', async () => {
        const a = await service.create(tenantA, 'clientes', { label: 'A', type: 'text' });
        const b = await service.create(tenantA, 'clientes', { label: 'B', type: 'text' });
        const c = await service.create(tenantA, 'clientes', { label: 'C', type: 'text' });

        const reordered = await service.reorder(tenantA, 'clientes', [c.id, a.id, b.id]);
        expect(reordered.map((f) => f.slug)).toEqual(['c', 'a', 'b']);
        expect(reordered.map((f) => f.position)).toEqual([0, 1, 2]);

        // ids ajenos o duplicados → 400.
        await expect(service.reorder(tenantA, 'clientes', [a.id, a.id, b.id])).rejects.toBeInstanceOf(
            BadRequestException,
        );
        await expect(service.reorder(tenantA, 'clientes', [a.id, 999999])).rejects.toBeInstanceOf(
            BadRequestException,
        );
    });

    it('remove elimina el campo', async () => {
        await service.create(tenantA, 'clientes', { label: 'Temp', type: 'text' });
        await service.remove(tenantA, 'clientes', 'temp');
        await expect(service.get(tenantA, 'clientes', 'temp')).rejects.toBeInstanceOf(NotFoundException);
    });

    // v0.1.257 — `is_indexed` ya no crea índices físicos: cada uno se sumaba
    // a la tabla COMPARTIDA `records` y le agregaba tiempo de planificación a
    // todas las consultas de todas las empresas, sin acelerar los filtros.
    it('is_indexed se guarda pero no crea ningún índice en Postgres', async () => {
        const monto = await service.create(tenantA, 'clientes', {
            label: 'Monto Indexado',
            type: 'currency',
            slug: 'monto_ix',
            is_indexed: true,
        });
        expect(monto.is_indexed).toBe(true);
        const r = await pg.db.execute(sql`select 1 from pg_indexes where indexname like ${`imcrm_ix_f${monto.id}%`}`);
        expect(r.rows).toHaveLength(0);
        // Sin tope: ya no hay índices que contar.
        const list = await listsService.create(tenantA, { name: 'Muchos' });
        for (let i = 0; i < 10; i++) {
            await service.create(tenantA, String(list.id), { label: `C${i}`, type: 'text', is_indexed: true });
        }
    });

    it('distinctValues: frecuencia desc, search bindeado y tipos sin autocomplete', async () => {
        const ciudad = await service.create(tenantA, 'clientes', { label: 'Ciudad', type: 'text' });
        const estado = await service.create(tenantA, 'clientes', {
            label: 'Estado',
            type: 'select',
            config: { options: [{ value: 'a', label: 'A' }] },
        });
        const key = `f${ciudad.id}`;
        await withTenant(pg.db, tenantA, (tx) =>
            tx.insert(records).values(
                ['Bogotá', 'Bogotá', 'Medellín', 'Cali', ''].map((v) => ({
                    tenantId: tenantA,
                    listId: listA,
                    data: v === '' ? {} : { [key]: v },
                    createdBy: 1,
                })),
            ),
        );

        const all = await service.distinctValues(tenantA, 'clientes', String(ciudad.id), '', 50);
        expect(all).toEqual([
            { value: 'Bogotá', count: 2 },
            { value: 'Cali', count: 1 },
            { value: 'Medellín', count: 1 },
        ]);

        // Search por substring, case-insensitive; el `%` del user va escapado.
        const searched = await service.distinctValues(tenantA, 'clientes', String(ciudad.id), 'bogo', 50);
        expect(searched).toEqual([{ value: 'Bogotá', count: 2 }]);
        expect(await service.distinctValues(tenantA, 'clientes', String(ciudad.id), '%', 50)).toEqual([]);

        // select está en la blacklist de autocomplete → [].
        expect(await service.distinctValues(tenantA, 'clientes', String(estado.id), '', 50)).toEqual([]);

        // Otro tenant no resuelve la lista → 404 (RLS + resolver).
        await expect(
            service.distinctValues(tenantB, String(listA), String(ciudad.id), '', 50),
        ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('conversión de tipo: migra datos, auto-genera options y rechaza los no convertibles', async () => {
        const ciudad = await service.create(tenantA, 'clientes', { label: 'Ciudad', type: 'text' });
        const monto = await service.create(tenantA, 'clientes', { label: 'Monto', type: 'text' });
        const kCiudad = `f${ciudad.id}`;
        const kMonto = `f${monto.id}`;
        await withTenant(pg.db, tenantA, (tx) =>
            tx.insert(records).values([
                { tenantId: tenantA, listId: listA, data: { [kCiudad]: 'Bogotá', [kMonto]: '450000' }, createdBy: 1 },
                { tenantId: tenantA, listId: listA, data: { [kCiudad]: 'Cali', [kMonto]: 'no-numérico' }, createdBy: 1 },
            ]),
        );

        // text → select SIN options: se generan de los valores distintos y
        // NADA se pierde.
        const asSelect = await service.update(tenantA, 'clientes', String(ciudad.id), { type: 'select' });
        expect(asSelect.type).toBe('select');
        const optionValues = (asSelect.config.options as Array<{ value: string }>).map((o) => o.value).sort();
        expect(optionValues).toEqual(['Bogotá', 'Cali']);

        // text → currency: los strings numéricos se coercionan a número; lo
        // no numérico se LIMPIA (jamás basura con el tipo equivocado).
        const asCurrency = await service.update(tenantA, 'clientes', String(monto.id), { type: 'currency' });
        expect(asCurrency.type).toBe('currency');
        const rows = await withTenant(pg.db, tenantA, (tx) =>
            tx.select({ data: records.data }).from(records).where(eq(records.tenantId, tenantA)),
        );
        const values = rows.map((r) => (r.data as Record<string, unknown>)[kMonto]).sort();
        expect(values).toEqual([450000, undefined]);

        // relation/file/computed no se convierten → 400.
        await expect(
            service.update(tenantA, 'clientes', String(ciudad.id), { type: 'relation' }),
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('doble envío: altas simultáneas con el mismo slug → una se crea y el resto es slug_taken (409)', async () => {
        const results = await Promise.allSettled(
            [1, 2, 3, 4].map(() => service.create(tenantA, 'clientes', { label: 'Teléfono', type: 'text', slug: 'telefono' })),
        );
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        for (const r of results) {
            if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
        }
    });

    it('conversión de tipo por lotes: muchas filas, una sentencia por lote, nada se pierde', async () => {
        const cant = await service.create(tenantA, 'clientes', { label: 'Cantidad', type: 'text' });
        const otro = await service.create(tenantA, 'clientes', { label: 'Otro', type: 'text' });
        const k = `f${cant.id}`;
        const ko = `f${otro.id}`;
        // 2.500 filas: cruza varios lotes (y el borde del último, incompleto).
        const rows = Array.from({ length: 2500 }, (_, i) => ({
            tenantId: tenantA,
            listId: listA,
            // Cada 7ª no es un número → se limpia; el resto se convierte.
            data: { [k]: i % 7 === 0 ? `x${i}` : String(i), [ko]: `otro-${i}` },
            createdBy: 1,
        }));
        await withTenant(pg.db, tenantA, (tx) => tx.insert(records).values(rows));
        await service.update(tenantA, 'clientes', String(cant.id), { type: 'number' });
        const after = await withTenant(pg.db, tenantA, (tx) =>
            tx.select({ data: records.data }).from(records).where(eq(records.listId, listA)).orderBy(records.id),
        );
        expect(after).toHaveLength(2500);
        after.forEach((r, i) => {
            const d = r.data as Record<string, unknown>;
            if (i % 7 === 0) expect(k in d).toBe(false);
            else expect(d[k]).toBe(i);
            // Los otros campos de la fila quedan intactos.
            expect(d[ko]).toBe(`otro-${i}`);
        });
    });

    it('conversión a texto: escribe lo que la persona leía (etiqueta, nombre, Sí/No)', async () => {
        const [u] = await pg.db.insert(users).values({ email: `ana${Date.now()}@x.test`, name: 'Ana Gómez', passwordHash: 'x' }).returning();
        await pg.db.insert(memberships).values({ tenantId: tenantA, userId: u!.id, role: 'agent' });
        const resp = await service.create(tenantA, 'clientes', { label: 'Resp', type: 'user' });
        const vip = await service.create(tenantA, 'clientes', { label: 'VIP', type: 'checkbox' });
        const estado = await service.create(tenantA, 'clientes', {
            label: 'Estado',
            type: 'select',
            config: { options: [{ value: 'pendiente_pago', label: 'Pendiente de pago' }] },
        });
        const vip2 = await service.create(tenantA, 'clientes', { label: 'VIP2', type: 'checkbox' });
        await withTenant(pg.db, tenantA, (tx) =>
            tx.insert(records).values([
                { tenantId: tenantA, listId: listA, data: { [`f${resp.id}`]: u!.id, [`f${vip.id}`]: true, [`f${estado.id}`]: 'pendiente_pago', [`f${vip2.id}`]: false }, createdBy: 1 },
            ]),
        );
        await service.update(tenantA, 'clientes', String(resp.id), { type: 'text' });
        await service.update(tenantA, 'clientes', String(vip.id), { type: 'text' });
        await service.update(tenantA, 'clientes', String(estado.id), { type: 'long_text' });
        // A select: las opciones nacen de Sí/No, no de true/false.
        const asSelect = await service.update(tenantA, 'clientes', String(vip2.id), { type: 'select' });
        expect((asSelect.config.options as Array<{ value: string }>).map((o) => o.value)).toEqual(['No']);

        const [row] = await withTenant(pg.db, tenantA, (tx) =>
            tx.select({ data: records.data }).from(records).where(eq(records.listId, listA)),
        );
        const data = row!.data as Record<string, unknown>;
        expect(data[`f${resp.id}`]).toBe('Ana Gómez');
        expect(data[`f${vip.id}`]).toBe('Sí');
        expect(data[`f${estado.id}`]).toBe('Pendiente de pago');
        expect(data[`f${vip2.id}`]).toBe('No');
    });

    it('aislamiento RLS: no se pueden ver/tocar campos de otra lista/tenant', async () => {
        await service.create(tenantA, 'clientes', { label: 'Secreto', type: 'text' });
        // tenantB tiene su propia lista 'clientes' (vacía): no ve la de tenantA.
        const listB = await listsService.create(tenantB, { name: 'Clientes' });
        expect(await service.list(tenantB, String(listB.id))).toHaveLength(0);

        // tenantB no puede resolver la lista de tenantA por su id → 404.
        await expect(service.list(tenantB, String(listA))).rejects.toBeInstanceOf(NotFoundException);
        // …ni pedir un campo de esa lista.
        await expect(service.get(tenantB, String(listA), 'secreto')).rejects.toBeInstanceOf(
            NotFoundException,
        );
    });

    describe('campo de título del registro (v0.1.136)', () => {
        it('sin elección, el primer campo de texto viene marcado is_primary', async () => {
            await service.create(tenantA, 'clientes', { label: 'Monto', type: 'currency' });
            const nombre = await service.create(tenantA, 'clientes', { label: 'Nombre', type: 'text' });
            await service.create(tenantA, 'clientes', { label: 'Notas', type: 'long_text' });

            const list = await service.list(tenantA, 'clientes');
            expect(list.filter((f) => f.is_primary).map((f) => f.id)).toEqual([nombre.id]);
        });

        it('la lista elige su campo de título y la marca se mueve', async () => {
            await service.create(tenantA, 'clientes', { label: 'Nombre', type: 'text' });
            const notas = await service.create(tenantA, 'clientes', { label: 'Notas', type: 'long_text' });

            await listsService.update(tenantA, 'clientes', { settings: { title_field_id: notas.id } });

            const list = await service.list(tenantA, 'clientes');
            expect(list.filter((f) => f.is_primary).map((f) => f.id)).toEqual([notas.id]);
        });

        it('un campo que no es de texto (o de otra lista) se rechaza', async () => {
            const monto = await service.create(tenantA, 'clientes', { label: 'Monto', type: 'currency' });
            const otra = await listsService.create(tenantA, { name: 'Otra' });
            const ajeno = await service.create(tenantA, String(otra.id), { label: 'Ajeno', type: 'text' });

            await expect(
                listsService.update(tenantA, 'clientes', { settings: { title_field_id: monto.id } }),
            ).rejects.toBeInstanceOf(BadRequestException);
            await expect(
                listsService.update(tenantA, 'clientes', { settings: { title_field_id: ajeno.id } }),
            ).rejects.toBeInstanceOf(BadRequestException);
        });
    });
});
