import { describe, expect, it } from 'vitest';
import { emailDesignSchema, emailTextDoc, type EmailBlock } from '@imagina-base/shared';

import { inlineKind, plainPatch, textMetrics } from './emailInline';
import { packTags, unpackTags } from './emailTags';

const parse = (b: unknown): EmailBlock => emailDesignSchema.parse({ blocks: [b] }).blocks[0]!;

describe('emailInline', () => {
    it('respeta el tope de cada campo', () => {
        expect(plainPatch(parse({ id: 'b', type: 'button' }), 'x'.repeat(200))).toEqual({ label: 'x'.repeat(120) });
        expect(plainPatch(parse({ id: 'h', type: 'heading' }), 'Hola')).toEqual({ text: 'Hola' });
    });

    it('sólo se escribe encima de lo que el editor sabe conservar', () => {
        expect(inlineKind(parse({ id: 'h', type: 'heading' }))).toBe('plain');
        expect(inlineKind(parse({ id: 't', type: 'text' }))).toBe('rich');
        expect(inlineKind(parse({ id: 't', type: 'text', doc: emailTextDoc('Hola') }))).toBe('rich');
        expect(inlineKind(parse({ id: 't', type: 'text', doc: { type: 'doc', content: [{ type: 'table', content: [] }] } }))).toBeNull();
        expect(inlineKind(parse({ id: 'i', type: 'image' }))).toBeNull();
        expect(inlineKind(null)).toBeNull();
    });

    it('separar y volver a unir las variables deja el texto idéntico, con su formato', () => {
        const link = { type: 'link', attrs: { href: 'https://ejemplo.test/{{record.id}}' } };
        const doc = {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Hola {{cliente}}, son {{ monto|moneda }}.' }, { type: 'text', marks: [{ type: 'bold' }], text: '{{fecha|+3d|larga}}' }] },
                { type: 'paragraph' },
                { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [link], text: 'Ver {{oportunidad}}' }] }] }] },
                { type: 'paragraph', content: [{ type: 'text', text: '{no} {{}} {{a}}{{b}}' }] },
            ],
        };
        const open = unpackTags(doc);
        expect(JSON.stringify(open)).toContain('"raw":"{{ monto|moneda }}"');
        expect(open.content?.[2]?.content?.[0]?.content?.[0]?.content?.[1]).toEqual({ type: 'mergeTag', attrs: { raw: '{{oportunidad}}' }, marks: [link] });
        expect(open.content?.[3]?.content?.map((n) => n.type)).toEqual(['text', 'mergeTag', 'mergeTag']);
        expect(packTags(open)).toEqual(doc);
        expect(packTags(doc)).toEqual(doc);
    });

    it('las medidas del texto son las del correo', () => {
        const d = emailDesignSchema.parse({ theme: { font_size: 16, line_height: 1.5 }, blocks: [{ id: 't', type: 'text', size: 'lg' }] });
        const t = d.blocks[0] as Extract<EmailBlock, { type: 'text' }>;
        expect(textMetrics(d, t)).toEqual({ size: 18, lineHeight: 27, gap: 14 });
        expect(textMetrics(d, { ...t, style: { font_size: 20 }, paragraph_spacing: 0 })).toEqual({ size: 20, lineHeight: 30, gap: 0 });
    });
});
