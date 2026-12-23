import { BadRequestException } from '@nestjs/common';
import { FIELD_TYPES, fieldConversionFit, tenantFormatSchema, type FieldType } from '@imagina-base/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fields, lists, memberships, records, teams, tenants, users } from '../src/db/schema';
import { withTenant } from '../src/db/tenant-tx';
import { convertFieldValue, type ConversionContext } from '../src/fields/field-conversion';
import { FieldsController } from '../src/fields/fields.controller';
import { FieldsRepository } from '../src/fields/fields.repository';
import { REQUIRE_CAPABILITY } from '../src/authz/require-capability.decorator';
import { FieldsService } from '../src/fields/fields.service';
import { ListsRepository } from '../src/lists/lists.repository';
import { ListsService } from '../src/lists/lists.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { TenantDb } from '../src/tenancy/tenant-db.service';
import { startPostgres, type TestPg } from './helpers/containers';

/** v0.1.525 — cambiar el tipo de un campo: el convertidor y su vista previa. */

const CO = tenantFormatSchema.parse({ number_format: 'dot_comma', date_format: 'dmy', timezone: 'America/Bogota' });

function ctx(patch: Partial<ConversionContext> = {}): ConversionContext {
    return {
        fromConfig: {},
        toConfig: {},
        format: CO,
        userNames: new Map([[7, 'Ana Gómez']]),
        members: new Map([['ana gómez', 7], ['ana gomez', 7], ['ana@x.test', 7]]),
        teamNames: new Map([[3, 'Ventas'], [4, 'Soporte']]),
        teams: new Map([['ventas', 3], ['soporte', 4]]),
        ...patch,
    };
}
const conv = (from: FieldType, to: FieldType, raw: unknown, patch: Partial<ConversionContext> = {}): unknown => convertFieldValue(from, to, raw, ctx(patch)).value;

describe('convertFieldValue', () => {
    it('un texto se lee con el formato de la empresa, sin adivinar', () => {
        expect(conv('text', 'number', '1.500.000')).toBe(1_500_000);
        expect(conv('text', 'currency', '$ 25.900')).toBe(25_900);
        // Con 3 decimales manda la empresa: en Colombia es mil quinientos.
        expect(conv('text', 'number', '1.500')).toBe(1500);
        expect(conv('text', 'number', '12,5')).toBe(12.5);
        for (const no of ['Apto 301', 'x7', '192.168.1.1', '1.2.3', 'Bogotá', '12/05/2026']) expect(conv('text', 'number', no), no).toBeNull();
        expect(conv('text', 'date', '31/12/2026')).toBe('2026-12-31');
        expect(conv('text', 'date', '2026-12-31')).toBe('2026-12-31');
        for (const no of ['Cliente 5', 'Bogotá', '31/02/2026']) expect(conv('text', 'date', no), no).toBeNull();
        expect(conv('text', 'checkbox', 'Sí')).toBe(true);
        expect(conv('text', 'checkbox', 'No')).toBe(false);
        expect(conv('text', 'checkbox', 'quizás')).toBeNull();
        expect(conv('text', 'percent', '35 %')).toBe(35);
        expect(conv('text', 'percent', '150%')).toBeNull();
        expect(conv('text', 'rating', '4 de 5')).toBe(4);
        expect(conv('text', 'rating', '4 clientes')).toBeNull();
        expect(conv('text', 'user', 'Ana Gomez')).toBe(7);
        expect(conv('text', 'user', '7')).toBeNull();
        expect(conv('text', 'team', 'ventas')).toEqual([3]);
        expect(conv('text', 'email', 'Bogotá')).toBeNull();
        expect(conv('text', 'email', ' Ana@X.test ')).toBe('ana@x.test');
    });

    it('un teléfono se busca dentro del texto; una dirección no es un teléfono', () => {
        const to = { toConfig: { default_country: 'CO' } };
        expect(conv('text', 'phone', '300 111 2233', to)).toBe('+573001112233');
        expect(convertFieldValue('text', 'phone', 'Cel: 300-111-2233 (Ana)', ctx(to))).toEqual({ value: '+573001112233', reduced: true });
        expect(conv('text', 'phone', 'Calle 10 # 20-30 apto 5', to)).toBeNull();
    });

    it('fecha ↔ fecha y hora: el día es el del reloj de la empresa', () => {
        expect(conv('date', 'datetime', '2026-10-20')).toBe('2026-10-20T05:00:00.000Z');
        // Las 9 de la noche del 20 en Bogotá ya son el 21 en Greenwich.
        expect(convertFieldValue('datetime', 'date', '2026-10-21T02:00:00.000Z', ctx())).toEqual({ value: '2026-10-20', reduced: true });
        expect(convertFieldValue('datetime', 'date', '2026-10-20T05:00:00.000Z', ctx())).toEqual({ value: '2026-10-20', reduced: false });
        expect(conv('date', 'text', '2026-10-20')).toBe('20/10/2026');
        expect(conv('datetime', 'text', '2026-10-21T02:00:00.000Z')).toBe('20/10/2026 21:00');
    });

    it('a una selección: encuentra la opción por su etiqueta, sin importar tildes', () => {
        const to = { toConfig: { options: [{ value: 'al_dia', label: 'Al día' }, { value: 'vencido', label: 'Vencido' }] } };
        expect(conv('text', 'select', 'AL DIA', to)).toBe('al_dia');
        expect(conv('text', 'select', 'Otro', to)).toBeNull();
        expect(conv('text', 'multi_select', 'Al día, vencido', to)).toEqual(['al_dia', 'vencido']);
    });

    it('desde una selección se lee la etiqueta; con varias opciones, avisa que sólo queda una', () => {
        const from = { fromConfig: { options: [{ value: 'a', label: 'Alta' }, { value: 'b', label: 'Baja' }, { value: 'diez', label: '10' }] }, toConfig: { options: [{ value: 'a', label: 'Alta' }, { value: 'b', label: 'Baja' }] } };
        expect(convertFieldValue('multi_select', 'select', ['a', 'b'], ctx(from))).toEqual({ value: 'a', reduced: true });
        expect(convertFieldValue('multi_select', 'select', ['b'], ctx(from))).toEqual({ value: 'b', reduced: false });
        expect(conv('select', 'number', 'diez', from)).toBe(10);
        expect(conv('multi_select', 'text', ['a', 'b'], from)).toBe('Alta, Baja');
        expect(conv('team', 'text', [3, 4])).toBe('Ventas, Soporte');
        expect(convertFieldValue('number', 'rating', 3.4, ctx())).toEqual({ value: 3, reduced: true });
    });

    it('lo anunciado como «no conserva nada» nunca escribe un dato, y lo «seguro» siempre entra', () => {
        const samples: Partial<Record<FieldType, unknown>> = {
            text: 'Hola', long_text: 'Hola\nmundo', number: 5, currency: 1500, select: 'a', multi_select: ['a'], date: '2026-10-20',
            datetime: '2026-10-20T15:00:00.000Z', checkbox: true, url: 'https://x.test', email: 'ana@x.test', user: 7, phone: '+573001112233',
            rating: 4, percent: 50, duration: 90, autonumber: 'TCK-1', team: [3],
        };
        for (const [from, raw] of Object.entries(samples) as Array<[FieldType, unknown]>) {
            for (const to of FIELD_TYPES) {
                const fit = from === to ? null : fieldConversionFit(from, to);
                if (fit === 'none') expect(conv(from, to, raw), `${from} → ${to}`).toBeNull();
                if (fit === 'all') expect(conv(from, to, raw), `${from} → ${to}`).not.toBeNull();
            }
        }
    });
});

it('la vista previa pide el mismo permiso que cambiar el campo', () => {
    const of = (method: 'update' | 'convertPreview'): unknown => Reflect.getMetadata(REQUIRE_CAPABILITY, FieldsController.prototype[method]);
    expect(of('convertPreview')).toEqual(['manage_fields']);
    expect(of('convertPreview')).toEqual(of('update'));
});

describe('FieldsService.convertPreview (Postgres real)', () => {
    let pg: TestPg;
    let listsService: ListsService;
    let service: FieldsService;
    let tenantId: number;
    let otherTenant: number;
    let listId: number;
    let ana: number;

    beforeAll(async () => {
        pg = await startPostgres();
        const tenantDb = new TenantDb(pg.db);
        const rt = new RealtimeService();
        listsService = new ListsService(tenantDb, new ListsRepository(), rt);
        service = new FieldsService(tenantDb, new FieldsRepository(), listsService, rt);
        const [t] = await pg.db.insert(tenants).values({ slug: 'acme', name: 'ACME', settings: { format: CO } }).returning();
        const [o] = await pg.db.insert(tenants).values({ slug: 'globex', name: 'Globex' }).returning();
        tenantId = t!.id;
        otherTenant = o!.id;
        const [u] = await pg.db.insert(users).values({ email: 'ana@x.test', name: 'Ana Gómez', passwordHash: 'x' }).returning();
        ana = u!.id;
        await pg.db.insert(memberships).values({ tenantId, userId: ana, role: 'agent' });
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
        listId = (await listsService.create(tenantId, { name: 'Clientes' })).id;
    });

    const fill = (fieldId: number, values: unknown[]): Promise<unknown> =>
        withTenant(pg.db, tenantId, (tx) => tx.insert(records).values(values.map((v) => ({ tenantId, listId, data: v === undefined ? {} : { [`f${fieldId}`]: v }, createdBy: ana }))));
    const stored = async (fieldId: number): Promise<unknown[]> =>
        (await withTenant(pg.db, tenantId, (tx) => tx.select({ data: records.data }).from(records).where(eq(records.listId, listId)).orderBy(records.id)))
            .map((r) => (r.data as Record<string, unknown>)[`f${fieldId}`]);

    it('texto → email: cuenta lo que se conserva y lo que quedaría vacío, con ejemplos, sin escribir nada', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Ciudad', type: 'text' });
        const values = ['ana@x.test', 'Bogotá', 'Cali', 'Bogotá', 'Medellín', 'Pasto', '', undefined];
        await fill(f.id, values);
        const preview = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'email' });
        expect(preview).toEqual({ total: 6, kept: 1, emptied: 5, emptied_examples: ['Bogotá', 'Cali', 'Medellín'], reduced: 0, reduced_examples: [], partial: false });
        // Sólo miró: ni el tipo ni los datos cambiaron.
        expect((await service.get(tenantId, 'clientes', String(f.id))).type).toBe('text');
        expect(await stored(f.id)).toEqual(values);
    });

    it('lo que anuncia es lo que pasa al convertir de verdad', async () => {
        const cases: Array<{ from: FieldType; config?: Record<string, unknown>; to: FieldType; toConfig?: Record<string, unknown>; values: unknown[] }> = [
            { from: 'text', to: 'number', values: ['1.500.000', '12,5', 'x7', 'Apto 301', '20'] },
            { from: 'text', to: 'date', values: ['31/12/2026', '2026-01-05', 'Cliente 5', 'mañana'] },
            { from: 'text', to: 'select', values: ['Bogotá', 'Cali', 'Cali', 'x'.repeat(300)] },
            { from: 'text', to: 'select', toConfig: { options: [{ value: 'bog', label: 'Bogotá' }] }, values: ['bogota', 'Cali'] },
            { from: 'percent', to: 'select', values: [50, 75] },
            { from: 'date', to: 'datetime', values: ['2026-10-20', '2026-11-01'] },
            { from: 'user', to: 'select', values: [ana] },
            { from: 'checkbox', to: 'select', values: [true, false] },
            {
                from: 'multi_select',
                config: { options: [{ value: 'a', label: 'Alta' }, { value: 'b', label: 'Baja' }] },
                to: 'select',
                values: [['a', 'b'], ['b'], []],
            },
        ];
        for (const [i, c] of cases.entries()) {
            const name = `${c.from} → ${c.to} (${i})`;
            await withTenant(pg.db, tenantId, (tx) => tx.delete(records).where(eq(records.tenantId, tenantId)));
            const f = await service.create(tenantId, 'clientes', { label: `Campo ${i}`, type: c.from, config: c.config });
            await fill(f.id, c.values);
            const preview = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: c.to, config: c.toConfig });
            await service.update(tenantId, 'clientes', String(f.id), { type: c.to, config: c.toConfig });
            const kept = (await stored(f.id)).filter((v) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)).length;
            expect(preview.kept, name).toBe(kept);
            expect(preview.kept + preview.emptied, name).toBe(preview.total);
        }
    });

    it('una fecha pasada a «fecha y hora» se conserva (antes quedaba todo vacío)', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Entrega', type: 'date' });
        await fill(f.id, ['2026-10-20']);
        await service.update(tenantId, 'clientes', String(f.id), { type: 'datetime' });
        expect(await stored(f.id)).toEqual(['2026-10-20T05:00:00.000Z']);
    });

    it('una fórmula se cuenta evaluándola en cada registro', async () => {
        const n = await service.create(tenantId, 'clientes', { label: 'Nota', type: 'text' });
        const f = await service.create(tenantId, 'clientes', { label: 'Copia', type: 'formula', config: { formula: '{Nota}' } });
        await fill(n.id, ['ana@x.test', 'Bogotá', 'Cali']);
        const preview = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'email' });
        expect(preview).toMatchObject({ total: 3, kept: 1, emptied: 2, emptied_examples: ['Bogotá', 'Cali'] });
        await service.update(tenantId, 'clientes', String(f.id), { type: 'email' });
        expect(await stored(f.id)).toEqual(['ana@x.test', undefined, undefined]);
    });

    it('los ejemplos no se le muestran a quien no ve el campo o no ve todos los registros', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Ciudad', type: 'text' });
        await fill(f.id, ['Bogotá', 'Cali']);
        const viewer = { role: 'agent', userId: ana } as never;
        const perms = (patch: Record<string, unknown>) => ({ permissions: { permissions: { agent: { view: 'all', create: true, edit: 'all', delete: 'none', fields_hidden: [], ...patch } } } });
        for (const patch of [{ view: 'own' }, { fields_hidden: ['ciudad'] }]) {
            await listsService.update(tenantId, 'clientes', { settings: perms(patch) } as never);
            const p = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'email' }, viewer);
            expect(p, JSON.stringify(patch)).toMatchObject({ total: 2, emptied: 2, emptied_examples: [] });
        }
        await listsService.update(tenantId, 'clientes', { settings: perms({}) } as never);
        const p = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'email' }, viewer);
        expect(p.emptied_examples).toEqual(['Bogotá', 'Cali']);
    });

    it('lo que no se puede convertir se rechaza igual; otra empresa no la alcanza', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Ciudad', type: 'text' });
        await expect(service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'relation' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.convertPreview(otherTenant, String(listId), String(f.id), { type: 'number' })).rejects.toMatchObject({ status: 404 });
    });

    it('un campo «Moneda» sin moneda elegida nace en la de la empresa', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Valor', type: 'currency' });
        expect(f.config).toMatchObject({ currency: 'COP', precision: 0 });
        const usd = await service.create(tenantId, 'clientes', { label: 'Valor USD', type: 'currency', config: { currency: 'USD' } });
        expect(usd.config).toMatchObject({ currency: 'USD' });
        const t = await service.create(tenantId, 'clientes', { label: 'Texto', type: 'text' });
        expect((await service.update(tenantId, 'clientes', String(t.id), { type: 'currency' })).config).toMatchObject({ currency: 'COP' });
    });

    it('equipos y personas: por su nombre, en los dos sentidos', async () => {
        const [team] = await withTenant(pg.db, tenantId, (tx) => tx.insert(teams).values({ tenantId, name: 'Ventas' }).returning());
        const f = await service.create(tenantId, 'clientes', { label: 'Área', type: 'team' });
        await fill(f.id, [[team!.id]]);
        await service.update(tenantId, 'clientes', String(f.id), { type: 'text' });
        expect(await stored(f.id)).toEqual(['Ventas']);
        await service.update(tenantId, 'clientes', String(f.id), { type: 'team' });
        expect(await stored(f.id)).toEqual([[team!.id]]);
    });

    // Al final a propósito: vaciar 60.000 registros antes de otra prueba tarda más que todas juntas.
    it('60.000 registros se revisan enteros y rápido', async () => {
        const f = await service.create(tenantId, 'clientes', { label: 'Ciudad', type: 'text' });
        await pg.pool.query(
            `INSERT INTO records (tenant_id, list_id, data, created_by) SELECT $1, $2, jsonb_build_object($3::text, CASE WHEN i % 4 = 0 THEN 'x' || i ELSE i::text END), $4 FROM generate_series(1, 60000) i`,
            [tenantId, listId, `f${f.id}`, ana],
        );
        const t0 = Date.now();
        const p = await service.convertPreview(tenantId, 'clientes', String(f.id), { type: 'number' });
        const ms = Date.now() - t0;
        expect(p).toMatchObject({ total: 60_000, kept: 45_000, emptied: 15_000, partial: false });
        console.log(`vista previa de 60.000 registros: ${ms} ms`);
        expect(ms).toBeLessThan(8000);
    });
});
