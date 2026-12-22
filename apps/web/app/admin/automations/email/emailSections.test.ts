import { describe, expect, it } from 'vitest';
import { EMAIL_DESIGN_MAX_BLOCKS, EMAIL_TEMPLATES, emailDesignSchema, emailTemplateDesign, renderEmailHtml } from '@imagina-base/shared';

import { canDrop, insertBlocksAt, makeBlock, targetAfter } from './emailDesignOps';
import { EMAIL_SECTIONS, fitTemplate, nameField, sectionByKey, summaryFields, tint, type SectionContext } from './emailSections';

const ctx: SectionContext = {
    company: 'Café $1 "Aurora"',
    accent: '#0e7490',
    fields: [
        { slug: 'numero', label: 'Número', type: 'autonumber' },
        { slug: 'oportunidad', label: 'Oportunidad', type: 'text' },
        { slug: 'cliente', label: 'Cliente', type: 'text' },
        { slug: 'etapa', label: 'Etapa', type: 'select' },
        { slug: 'monto', label: 'Monto', type: 'currency' },
        { slug: 'notas', label: 'Notas', type: 'long_text' },
        { slug: 'cierre', label: 'Cierre', type: 'date' },
        { slug: 'origen', label: 'Origen', type: 'select' },
        { slug: 'contactos', label: 'Contactos', type: 'relation' },
    ],
};

describe('emailSections', () => {
    it('cada sección arma bloques que el schema acepta y con ids propios en cada uso', () => {
        for (const s of EMAIL_SECTIONS) {
            for (const c of [ctx, { fields: [], company: '', accent: '#123456' }]) {
                const blocks = [...s.build(c), ...s.build(c)];
                const parsed = emailDesignSchema.safeParse({ blocks });
                expect(parsed.success, s.key).toBe(true);
                const ids = JSON.stringify(blocks).match(/"id":"[^"]+"/g) ?? [];
                expect(new Set(ids).size, s.key).toBe(ids.length);
                // Lo que se guarda es lo que se armó: el schema no descarta nada.
                expect(JSON.parse(JSON.stringify(parsed.data?.blocks)), s.key).toMatchObject(JSON.parse(JSON.stringify(blocks)) as object);
            }
        }
        expect(new Set(EMAIL_SECTIONS.map((s) => s.key)).size).toBe(EMAIL_SECTIONS.length);
    });

    it('usa los campos de la lista: el nombre, el monto y los que sirven para un resumen', () => {
        expect(nameField(ctx.fields)).toBe('cliente');
        expect(nameField([{ slug: 'c1', label: 'Nombre del paciente', type: 'text' }])).toBe('c1');
        expect(nameField([{ slug: 'titulo', label: 'Título', type: 'text' }])).toBeNull();
        expect(summaryFields(ctx.fields)).toEqual(['oportunidad', 'cliente', 'etapa', 'monto', 'cierre']);
        expect(sectionByKey('greeting')?.build(ctx)[0]).toMatchObject({ text: 'Hola, {{cliente}}' });
        expect(JSON.stringify(sectionByKey('figure')?.build(ctx))).toContain('{{monto|moneda}}');
        expect(JSON.stringify(sectionByKey('figure')?.build({ ...ctx, fields: [] }))).toContain('{{record.id}}');
    });

    it('una sección entra entera, en su lugar y con el tope de bloques', () => {
        const base = emailDesignSchema.parse({ blocks: [{ id: 'a', type: 'divider' }, { id: 'c', type: 'columns', columns: [{ blocks: [{ id: 'x', type: 'text' }] }, { blocks: [] }] }] });
        const blocks = sectionByKey('cta')!.build(ctx);
        const r = insertBlocksAt(base, blocks, { parentId: null, columnIndex: null, index: 1 });
        expect(r.design.blocks.map((b) => b.id)).toEqual(['a', ...blocks.map((b) => b.id), 'c']);
        expect(r.id).toBe(blocks[0]!.id);
        // Dentro de una columna no cabe; con un bloque interno elegido va debajo de la fila.
        const src = { kind: 'section' as const, key: 'cta', count: 3 };
        expect(canDrop(base, src, { parentId: 'c', columnIndex: 0, index: 0 })).toBe(false);
        expect(targetAfter(base, 'x', null)).toEqual({ parentId: null, columnIndex: null, index: 2 });
        expect(targetAfter(base, 'x', 'text')).toEqual({ parentId: 'c', columnIndex: 0, index: 1 });
        expect(targetAfter(base, 'x', 'fields')).toEqual({ parentId: null, columnIndex: null, index: 2 });
        expect(targetAfter(base, null, 'text')).toEqual({ parentId: null, columnIndex: null, index: 2 });
        const full = { ...base, blocks: Array.from({ length: EMAIL_DESIGN_MAX_BLOCKS - 2 }, () => makeBlock('divider')) };
        expect(insertBlocksAt(full, blocks, { parentId: null, columnIndex: null, index: 0 })).toEqual({ design: full, id: null });
    });

    it('una plantilla llega con los campos y la empresa de esta lista', () => {
        for (const t of EMAIL_TEMPLATES) {
            const d = fitTemplate(emailTemplateDesign(t.key, '#123456'), ctx);
            expect(emailDesignSchema.safeParse(d).success, t.key).toBe(true);
            expect(renderEmailHtml(d, { resolve: (s) => s, preview: true }), t.key).not.toContain('Elige qué campos mostrar');
            expect(JSON.stringify(d), t.key).not.toContain('Tu empresa');
        }
        const simple = fitTemplate(emailTemplateDesign('simple'), ctx);
        expect(simple.blocks.some((b) => b.type === 'heading' && b.text === 'Hola, {{cliente}}')).toBe(true);
    });

    it('tint aclara un color hacia el blanco', () => {
        expect(tint('#000000', 0.5)).toBe('#808080');
        expect(tint('#0e7490', 1)).toBe('#ffffff');
        expect(tint('nada', 0.5)).toBe('#f3f6f9');
    });
});
