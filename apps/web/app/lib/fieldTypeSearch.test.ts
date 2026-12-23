import { afterEach, describe, expect, it } from 'vitest';

import { FIELD_TYPE_OPTIONS, searchFieldTypes } from '@/lib/fieldTypeCatalog';
import { newFieldConfig } from '@/lib/newFieldConfig';
import { getTenantFormat, setTenantFormat } from '@/lib/tenantFormat';

const found = (q: string): string[] => searchFieldTypes(FIELD_TYPE_OPTIONS, q).map((o) => o.key);

describe('v0.1.525 — buscar un tipo de campo como lo llama la gente', () => {
    it.each([
        ['telefono', 'phone'],
        ['Teléfono', 'phone'],
        ['celular', 'phone'],
        ['whatsapp', 'phone'],
        ['precio', 'currency'],
        ['Precios', 'currency'],
        ['dinero', 'currency'],
        ['desplegable', 'select'],
        ['lista desplegable', 'select'],
        ['estado', 'select'],
        ['correo', 'email'],
        ['casilla', 'checkbox'],
        ['check', 'checkbox'],
        ['foto', 'image'],
        ['fotos', 'image'],
        ['adjunto', 'file'],
        ['enlace', 'url'],
        ['link', 'url'],
        ['responsable', 'user'],
        ['numero', 'number'],
        ['parrafos', 'long_text'],
        ['consecutivo', 'autonumber'],
        ['estrellas', 'rating'],
        ['calificacion', 'rating'],
    ])('«%s» encuentra %s', (query, key) => {
        expect(found(query)).toContain(key);
    });

    it('lo que no existe sigue sin encontrar nada, y vacío muestra todo', () => {
        expect(found('zzz')).toEqual([]);
        expect(found('  ')).toHaveLength(FIELD_TYPE_OPTIONS.length);
        expect(found('precio')).toEqual(['currency']);
    });
});

describe('v0.1.525 — con qué nace un campo según la empresa', () => {
    const before = getTenantFormat();
    afterEach(() => setTenantFormat(before));

    it('en Colombia: pesos sin centavos y teléfonos de Colombia', () => {
        setTenantFormat({ ...before, timezone: 'America/Bogota' });
        expect(newFieldConfig('currency')).toEqual({ currency: 'COP', precision: 0 });
        expect(newFieldConfig('phone')).toEqual({ default_country: 'CO' });
        setTenantFormat({ ...before, timezone: 'America/Mexico_City' });
        expect(newFieldConfig('currency')).toEqual({ currency: 'MXN' });
        expect(newFieldConfig('text')).toEqual({});
    });
});
