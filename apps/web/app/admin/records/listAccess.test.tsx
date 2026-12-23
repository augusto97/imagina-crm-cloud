// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listsKeys } from '@/hooks/useLists';
import { fieldsKeys, useFields, visibleFieldsOf } from '@/hooks/useFields';
import { setBootData } from '@/lib/boot';
import { CAP, useCan } from '@/lib/permissions';
import type { FieldEntity } from '@/types/field';
import type { ListSummary, MyListAccess } from '@/types/list';
import type { RecordEntity } from '@/types/record';

import { ListAccessById, deniedCapsFor, recordReach, useRecordReach } from './listAccess';

/**
 * v0.1.525 — Las pantallas de registros no muestran los campos que el rol no ve
 * (antes salían vacíos y editables) ni ofrecen lo que el servidor rechaza.
 */
const field = (id: number, slug: string, over: Partial<FieldEntity> = {}): FieldEntity =>
    ({ id, slug, label: slug, type: 'text', config: {}, position: id, ...over }) as FieldEntity;

const FIELDS = [
    field(1, 'nombre'),
    field(2, 'secreto', { type: 'number' }),
    field(3, 'doble', { type: 'computed', config: { operation: 'sum', inputs: [2] } }),
    field(4, 'responsable', { type: 'user' }),
];

const access = (over: Partial<MyListAccess> = {}): MyListAccess => ({
    readonly_field_ids: [],
    hidden_field_slugs: ['secreto'],
    view: 'all',
    create: true,
    edit: 'all',
    delete: 'all',
    ...over,
});

const record = (created_by: number, fields: Record<string, unknown> = {}): RecordEntity =>
    ({ id: 10, list_id: 7, created_by, fields }) as unknown as RecordEntity;

describe('campos que el rol no ve', () => {
    it('quita los ocultos y los calculados que salen de ellos', () => {
        expect(visibleFieldsOf(FIELDS, ['secreto']).map((f) => f.slug)).toEqual(['nombre', 'responsable']);
        expect(visibleFieldsOf(FIELDS, [])).toBe(FIELDS);
        expect(visibleFieldsOf(FIELDS, undefined)).toBe(FIELDS);
    });
});

describe('lo que la lista le quita al rol', () => {
    it('sin límites (o con un servidor anterior que no los manda) no quita nada', () => {
        expect(deniedCapsFor(access())).toBeNull();
        expect(deniedCapsFor({ readonly_field_ids: [], hidden_field_slugs: [] })).toBeNull();
        expect(deniedCapsFor(null)).toBeNull();
    });

    it('sin crear, tampoco importar; sin editar ni borrar, tampoco las acciones en lote', () => {
        expect([...deniedCapsFor(access({ create: false }))!]).toEqual([CAP.CREATE_RECORDS, CAP.IMPORT_RECORDS]);
        const both = deniedCapsFor(access({ edit: 'none', delete: 'none' }))!;
        expect(both.has(CAP.EDIT_OWN_RECORDS)).toBe(true);
        expect(both.has(CAP.DELETE_OWN_RECORDS)).toBe(true);
        expect(both.has(CAP.BULK_ACTIONS)).toBe(true);
        expect(both.has(CAP.EXPORT_RECORDS)).toBe(false);
    });

    it('sin ver, nada', () => {
        const none = deniedCapsFor(access({ view: 'none', create: false }))!;
        for (const c of [CAP.VIEW_RECORDS, CAP.CREATE_RECORDS, CAP.EDIT_RECORDS, CAP.DELETE_RECORDS, CAP.EXPORT_RECORDS]) expect(none.has(c), c).toBe(true);
    });
});

describe('el alcance sobre UN registro', () => {
    it('«propios»: los que creó, no los demás', () => {
        const a = access({ edit: 'own', delete: 'none' });
        expect(recordReach(a, record(5), FIELDS, 5)).toEqual({ edit: true, delete: false });
        expect(recordReach(a, record(9), FIELDS, 5)).toEqual({ edit: false, delete: false });
    });

    it('«asignados»: por la persona o por uno de sus equipos', () => {
        const a = access({ edit: 'assigned', assignment: { user_field_id: 4, team_field_id: null, team_ids: [] } });
        expect(recordReach(a, record(9, { responsable: 5 }), FIELDS, 5).edit).toBe(true);
        expect(recordReach(a, record(9, { responsable: 6 }), FIELDS, 5).edit).toBe(false);
        const equipo = [...FIELDS, field(8, 'equipo', { type: 'team' as FieldEntity['type'] })];
        const t = access({ edit: 'assigned', assignment: { user_field_id: null, team_field_id: 8, team_ids: [3] } });
        expect(recordReach(t, record(9, { equipo: [3] }), equipo, 5).edit).toBe(true);
        expect(recordReach(t, record(9, { equipo: [4] }), equipo, 5).edit).toBe(false);
    });

    it('si no se puede saber desde aquí, no bloquea: decide el servidor', () => {
        const a = access({ hidden_field_slugs: ['responsable'], edit: 'assigned', assignment: { user_field_id: 4, team_field_id: null, team_ids: [] } });
        expect(recordReach(a, record(9), FIELDS, 5).edit).toBe(true);
    });
});

describe('en pantalla', () => {
    beforeEach(() => {
        setBootData({ restRoot: '/api/v1', tenantId: 1, user: { id: 5, displayName: 'Ana', avatar: '', capabilities: { [CAP.CREATE_RECORDS]: true, [CAP.DELETE_OWN_RECORDS]: true } } });
    });
    afterEach(cleanup);

    function Probe(): JSX.Element {
        const fields = useFields(7);
        const canCreate = useCan(CAP.CREATE_RECORDS);
        const reach = useRecordReach(record(9));
        return (
            <p>
                {fields.data?.map((f) => f.slug).join(',')} · {canCreate ? 'crea' : 'no crea'} · {reach.delete ? 'borra' : 'no borra'}
            </p>
        );
    }

    const show = (caps: Record<string, boolean>, wrapped: boolean): string => {
        setBootData({ restRoot: '/api/v1', tenantId: 1, user: { id: 5, displayName: 'Ana', avatar: '', capabilities: caps } });
        const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
        const list = { id: 7, slug: 'obras', name: 'Obras', my_access: access({ create: false, delete: 'own' }) } as unknown as ListSummary;
        qc.setQueryData(listsKeys.list(), [list]);
        qc.setQueryData(fieldsKeys.forList(7), FIELDS);
        render(<QueryClientProvider client={qc}>{wrapped ? <ListAccessById listId="obras"><Probe /></ListAccessById> : <Probe />}</QueryClientProvider>);
        const text = screen.getByText(/crea/).textContent ?? '';
        cleanup();
        return text;
    };

    it('en las pantallas de registros: sin el campo oculto, sin crear y sin borrar lo ajeno', () => {
        expect(show({ [CAP.CREATE_RECORDS]: true }, true)).toBe('nombre,responsable · no crea · no borra');
    });

    it('quien configura la lista lo sigue viendo en los ajustes, no en los registros', () => {
        const caps = { [CAP.CREATE_RECORDS]: true, [CAP.MANAGE_FIELDS]: true };
        expect(show(caps, false)).toBe('nombre,secreto,doble,responsable · crea · borra');
        expect(show(caps, true)).toBe('nombre,responsable · no crea · no borra');
        // Quien no configura nada, en ninguna parte.
        expect(show({ [CAP.CREATE_RECORDS]: true }, false)).toBe('nombre,responsable · crea · borra');
    });
});
