import { describe, expect, it } from 'vitest';

import type { ActionSpec } from '@/types/automation';
import type { FieldEntity } from '@/types/field';
import type { ListSummary } from '@/types/list';

import { branchesOf, cardHeight, noteLines, plainText, stepPreview, toneOf, triggerPreview, waitTitle, type PreviewContext } from './stepPreview';

const field = (id: number, slug: string, label: string, type: string, config: object = {}): FieldEntity => ({ id, slug, label, type, config }) as unknown as FieldEntity;
const fields = [
    field(1, 'nombre', 'Nombre', 'text'),
    field(2, 'correo', 'Correo', 'email'),
    field(3, 'estado', 'Estado', 'select', { options: [{ value: 'nuevo', label: 'Nuevo' }, { value: 'propuesta', label: 'Propuesta enviada' }] }),
    field(4, 'respondio', 'Respondió', 'checkbox'),
    field(5, 'vence', 'Vence', 'date'),
    field(6, 'responsable', 'Responsable', 'user'),
];
const lists = [{ id: 7, name: 'Clientes', slug: 'clientes' }] as unknown as ListSummary[];
const ctx: PreviewContext = { fields, lists, now: new Date('2026-06-10T15:00:00Z'), timeZone: 'America/Bogota' };
const show = (s: ActionSpec) => {
    const p = stepPreview(s, ctx);
    return { title: p.title, rows: p.rows.map((r) => r.map((x) => x.t).join(' ')) };
};

describe('vista previa de cada paso', () => {
    it('correo: a quién, asunto y mensaje, con las variables por su nombre', () => {
        const spec: ActionSpec = { type: 'send_email', config: { to: '{{correo}}', subject: 'Propuesta para {{nombre}}', body: '<p>Hola <b>{{nombre}}</b>, va la propuesta.</p>', is_html: true } };
        expect(show(spec)).toEqual({ title: 'Propuesta para Nombre', rows: ['Para Correo', 'Hola Nombre , va la propuesta.'] });
        expect(stepPreview(spec, ctx).rows[0]!.map((p) => p.c)).toEqual(['label', 'var']);
        // Una variable que no existe se marca en la misma tarjeta.
        expect(stepPreview({ type: 'send_email', config: { to: '{{coreo}}' } }, ctx).rows[0]![1]).toEqual({ t: 'Coreo', c: 'warn' });
        expect(show({ type: 'send_email', config: {} })).toEqual({ title: 'Sin asunto todavía', rows: ['Para Elige a quién llega'] });
    });
    it('cambiar un campo: el campo y el valor, con la etiqueta de la opción', () => {
        expect(show({ type: 'update_field', config: { values: { estado: 'propuesta' } } })).toEqual({ title: 'Cambia «Estado»', rows: ['Estado → Propuesta enviada'] });
        expect(show({ type: 'update_field', config: { values: { estado: 'nuevo', respondio: true, vence: '', nombre: 'x' } } })).toEqual({
            title: 'Cambia 4 campos',
            rows: ['Estado → Nuevo', 'Respondió → Sí', 'Vence → vacío', 'y 1 campo más'],
        });
        expect(show({ type: 'update_field', config: {} }).title).toBe('Elige qué campo cambiar');
    });
    it('decidir: la pregunta entera; con varias reglas, cada una en su renglón', () => {
        expect(show({ type: 'if_else', config: { condition: [{ slug: 'estado', op: 'eq', value: 'nuevo' }] } })).toEqual({ title: '¿Estado es Nuevo?', rows: [] });
        expect(show({ type: 'if_else', config: { condition: [{ slug: 'estado', op: 'eq', value: 'nuevo' }, { slug: 'correo', op: 'is_not_null', value: null }] } })).toEqual({
            title: '¿Cumple las 2 condiciones?',
            rows: ['Estado es Nuevo', 'Correo tiene valor'],
        });
        expect(show({ type: 'if_else', config: {} }).title).toBe('Elige la condición');
    });
    it('esperar: cuánto, y un ejemplo con las fechas de hoy', () => {
        const w: ActionSpec = { type: 'wait', config: { mode: 'duration', amount: 2, unit: 'days' } };
        const p = stepPreview(w, ctx);
        expect(p.title).toBe('2 días');
        expect(p.dates?.from).toMatch(/10/);
        expect(p.dates?.to).toMatch(/12/);
        expect(waitTitle({ type: 'wait', config: { mode: 'until_field', date_field: 'vence' } }, fields)).toMatch(/^Hasta «Vence»|^Hasta/);
        // Hasta la fecha de un campo: sin un registro no se sabe cuándo.
        expect(stepPreview({ type: 'wait', config: { mode: 'until_field', date_field: 'vence' } }, ctx).dates).toBeUndefined();
    });
    it('aviso, registro nuevo y webhook', () => {
        expect(show({ type: 'notify_in_app', config: { title: 'Revisa a {{nombre}}', person_field_ids: [6] } }).title).toBe('Revisa a Nombre');
        expect(show({ type: 'create_record', config: { target_list: 7, values: { nombre: '{{nombre}}' } } })).toEqual({ title: 'En «Clientes»', rows: ['Nombre → Nombre'] });
        expect(show({ type: 'call_webhook', config: { url: 'https://hooks.ejemplo.test/ventas?x=1' } }).title).toBe('POST hooks.ejemplo.test');
    });
    it('el disparador: qué cambia y a qué valor', () => {
        const p = triggerPreview('field_changed', { field: 'estado', from_value: 'nuevo', to_value: 'propuesta' }, ctx);
        expect(p.title).toBe('Cambia «Estado»');
        expect(p.rows[0]!.map((x) => x.t)).toEqual(['Nuevo', '→', 'Propuesta enviada']);
        expect(triggerPreview('field_changed', {}, ctx).rows[0]![0]!.c).toBe('warn');
        expect(triggerPreview('record_created', {}, ctx).title).toMatch(/^Se /);
    });
    it('el alto sale del contenido: más renglones, más alta', () => {
        const one = stepPreview({ type: 'update_field', config: { values: { estado: 'nuevo' } } }, ctx);
        const none = stepPreview({ type: 'if_else', config: { condition: [{ slug: 'estado', op: 'eq', value: 'nuevo' }] } }, ctx);
        expect(cardHeight(none, false)).toBe(64);
        expect(cardHeight(one, false)).toBeGreaterThan(cardHeight(none, false));
        expect(cardHeight(one, true) - cardHeight(one, false)).toBe(41);
        expect(noteLines(null)).toBe(0);
        expect(noteLines({ text: 'Corta' })).toBe(1);
        expect(noteLines({ text: 'x'.repeat(500) })).toBe(8);
    });
    it('un mismo grupo, un mismo color', () => {
        expect([toneOf('send_email'), toneOf('update_field'), toneOf('wait'), toneOf('if_else'), toneOf('ask_ai')]).toEqual(['violet', 'green', 'amber', 'blue', 'pink']);
    });
    it('las ramas, con el nombre que ve la persona', () => {
        const sw: ActionSpec = { type: 'switch', config: { source_field_id: 3, cases: [{ op: 'eq', value: 'propuesta', label: '', actions: [] }], default_actions: [] } };
        expect(branchesOf(sw, fields).map((b) => [b.key, b.label])).toEqual([['case0', 'Propuesta enviada'], ['default', 'En otro caso']]);
        expect(branchesOf({ type: 'send_email', config: {}, on_error: { mode: 'steps', actions: [] } }, fields).map((b) => b.key)).toEqual(['fail']);
        expect(branchesOf({ type: 'send_email', config: {} }, fields)).toEqual([]);
        expect(plainText('{{ correo | upper }} y {{x_y}}', fields)).toBe('Correo y X y');
    });
});
