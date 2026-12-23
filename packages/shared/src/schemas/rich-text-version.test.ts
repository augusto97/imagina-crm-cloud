import { describe, expect, it } from 'vitest';

import { richDocToPlainText, richDocVersion, updateRecordDescriptionSchema, type RichDoc } from './rich-text';

const doc = (text: string): RichDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('richDocVersion (v0.1.525)', () => {
    it('no depende del orden de las claves ni de las que valen undefined', () => {
        const a = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2, x: null }, content: [] }] } as RichDoc;
        const b = { content: [{ content: [], attrs: { x: null, level: 2, y: undefined }, type: 'heading' }], type: 'doc' } as unknown as RichDoc;
        expect(richDocVersion(a)).toBe(richDocVersion(b));
    });

    it('cambia con el contenido, y «sin descripción» es una versión más', () => {
        expect(richDocVersion(doc('hola'))).not.toBe(richDocVersion(doc('holb')));
        expect(richDocVersion(null)).toBe('empty');
        expect(richDocVersion(undefined)).toBe('empty');
        expect(richDocVersion(doc(''))).not.toBe('empty');
        expect(richDocVersion(doc('x'.repeat(100_000))).length).toBeLessThanOrEqual(64);
    });

    it('viaja en el cuerpo del guardado (opcional)', () => {
        expect(updateRecordDescriptionSchema.parse({ description: null })).toEqual({ description: null });
        expect(updateRecordDescriptionSchema.parse({ description: null, base_version: 'empty' }).base_version).toBe('empty');
    });
});

describe('richDocToPlainText', () => {
    it('las menciones salen con su nombre (el resumen decía «Coordinar con y con»)', () => {
        const text = (t: string): RichDoc => ({ type: 'text', text: t }) as RichDoc;
        const node = (type: string, label?: string): RichDoc => ({ type, attrs: { id: 5, ...(label !== undefined ? { label } : {}) } }) as RichDoc;
        const d = {
            type: 'doc',
            content: [{ type: 'paragraph', content: [text('Con '), node('mentionUser', 'Ana Ruiz'), text(' y '), node('mentionTeam', '@Ventas'), text(' por '), node('mentionRecord', 'Pedido 12'), node('mentionUser')] }],
        } as RichDoc;
        expect(richDocToPlainText(d)).toBe('Con @Ana Ruiz y @Ventas por Pedido 12');
    });
});
