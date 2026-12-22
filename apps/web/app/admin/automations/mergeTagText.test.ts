import { describe, expect, it } from 'vitest';

import type { FieldEntity } from '@/types/field';

import { docToText, formatsFor, normalizeText, parseTag, splitTags, tagForField, tagLabel, textToDoc, withFormat } from './mergeTagText';

const field = (id: number, slug: string, label: string, type: FieldEntity['type']): FieldEntity => ({ id, slug, label, type, config: {} }) as unknown as FieldEntity;
const FIELDS = [
    field(1, 'cliente', 'Cliente', 'text'),
    field(2, 'etapa', 'Etapa', 'select'),
    field(3, 'monto', 'Monto', 'currency'),
    field(4, 'vence', 'Vence', 'date'),
    field(5, 'responsable', 'Responsable', 'user'),
    field(6, 'reunion', 'Reunión', 'datetime'),
];
const label = (raw: string, names = new Map<string, string>()): string => tagLabel(raw, FIELDS, names, (b) => `¿${b}?`);

describe('el texto y sus variables', () => {
    it('parte lo escrito y cada variable', () => {
        expect(splitTags('Hola {{cliente}}: {{ monto|moneda }}.')).toEqual([{ text: 'Hola ' }, { raw: '{{cliente}}' }, { text: ': ' }, { raw: '{{ monto|moneda }}' }, { text: '.' }]);
    });

    it.each([
        ['', true],
        ['Hola {{cliente}}', false],
        ['{{a}}{{b}}', false],
        ['Hola {{ cliente }}:\n\n  Tu propuesta\n', true],
        ['{"id": {{record.id}}, "x": {"y": "{{cliente|label}}"}}', true],
        ['llaves sueltas {{ } {{}} {{cli', true],
        ['  espacios  al principio y al final  ', true],
        ['<td style="a:b">\n\t{{cliente}}\n</td>', true],
    ])('va y vuelve del editor sin cambiar un carácter: %j', (text, multiline) => {
        expect(docToText(textToDoc(text, multiline))).toBe(text);
    });

    it('en una casilla de una línea los saltos pasan a espacios', () => {
        expect(normalizeText('uno\r\ndos\n\ntres', false)).toBe('uno dos tres');
        expect(docToText(textToDoc('uno\ndos', false))).toBe('uno dos');
        expect(textToDoc('uno\r\ndos', true).content).toHaveLength(2);
    });

    it('una variable no cruza renglones', () => {
        expect(splitTags('{{cli\nente}}')).toEqual([{ text: '{{cli\nente}}' }]);
    });
});

describe('cómo se lee una variable', () => {
    it('con el nombre del campo, no con su código', () => {
        expect(label('{{cliente}}')).toBe('Cliente');
        expect(label('{{etapa|label}}')).toBe('Etapa');
        expect(label('{{monto|moneda}}')).toBe('Monto');
        expect(label('{{responsable.nombre}}')).toBe('Responsable');
    });

    it('dice lo que cambia el dato', () => {
        expect(label('{{responsable.email}}')).toBe('Responsable · correo');
        expect(label('{{monto|pesos|mayusculas}}')).toBe('Monto · en letras, en mayúsculas');
        expect(label('{{before.vence|+1m|-1d}}')).toBe('Vence · antes, +1 mes, −1 día');
        expect(label('{{vence|+2m|larga}}')).toBe('Vence · +2 meses, fecha larga');
    });

    it('lo que no es un campo usa el catálogo y, si no, su código en palabras', () => {
        const names = new Map([['pdf.link', 'Enlace al PDF generado']]);
        expect(label('{{pdf.link}}', names)).toBe('Enlace al PDF generado');
        expect(label('{{pdf.link|qr}}', names)).toBe('Enlace al PDF generado');
        expect(label('{{webhook.body.x}}', names)).toBe('¿webhook.body.x?');
    });
});

describe('la forma con que entra y se cambia', () => {
    it('para una persona, con formato; para otro sistema, tal como se guarda', () => {
        const as = (use: 'text' | 'email' | 'raw'): string[] => FIELDS.map((f) => tagForField(f, use));
        expect(as('text')).toEqual(['cliente', 'etapa|label', 'monto|moneda', 'vence|fecha', 'responsable.nombre', 'reunion|fechahora']);
        expect(as('raw')).toEqual(['cliente', 'etapa', 'monto', 'vence', 'responsable', 'reunion']);
        expect(as('email')[4]).toBe('responsable.email');
    });

    it('cambiar la forma respeta el valor anterior y las cuentas de fechas', () => {
        expect(withFormat('{{before.vence|+1m|fecha}}', '|larga', FIELDS)).toBe('{{before.vence|+1m|larga}}');
        expect(withFormat('{{responsable.email}}', '.nombre', FIELDS)).toBe('{{responsable.nombre}}');
        expect(withFormat('{{etapa|label}}', '', FIELDS)).toBe('{{etapa}}');
        expect(withFormat('{{pdf.link}}', '|qr', FIELDS)).toBe('{{pdf.link}}');
    });

    it('la forma guardada es una de las que se ofrecen', () => {
        for (const f of FIELDS) {
            for (const option of formatsFor(f)) {
                expect(parseTag(withFormat(`{{${f.slug}}}`, option.suffix, FIELDS), FIELDS).suffix).toBe(option.suffix);
            }
        }
    });
});
