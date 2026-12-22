import { describe, expect, it } from 'vitest';

import { fixedTagName, searchSections, tagNames, type CatalogSection } from './mergeTagCatalog';

const SECTIONS: CatalogSection[] = [
    { id: 'fields', title: 'Campos del registro', items: [{ tag: 'telefono', label: 'Teléfono' }, { tag: 'monto', label: 'Monto' }] },
    { id: 'payment', title: 'Cobro', items: [{ tag: 'pago.link', label: 'Link de pago' }] },
];

describe('buscar una variable', () => {
    it('sin importar tildes ni mayúsculas, por nombre, código o grupo', () => {
        const tags = (q: string): string[] => searchSections(SECTIONS, q).flatMap((s) => s.items.map((i) => i.tag));
        expect(tags('TELÉF')).toEqual(['telefono']);
        expect(tags('telef')).toEqual(['telefono']);
        expect(tags('pago.li')).toEqual(['pago.link']);
        expect(tags('cobro link')).toEqual(['pago.link']);
        expect(tags('nada de esto')).toEqual([]);
        expect(tags('  ')).toHaveLength(3);
    });

    it('nombra las variables fijas para los textos de ayuda', () => {
        expect(fixedTagName('pdf.link')).toBe('Enlace al PDF generado');
        expect(fixedTagName('error.mensaje')).toBeTruthy();
        expect(fixedTagName('pago.link')).toBeTruthy();
        expect(fixedTagName('inventada')).toBeUndefined();
        expect(tagNames(SECTIONS).get('pago.link')).toBe('Link de pago');
    });
});
