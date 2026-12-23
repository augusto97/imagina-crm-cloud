import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { installZodEs, zodErrorMap, zodErrorSummary } from './zod-es';

describe('errores de validación en español', () => {
    beforeAll(() => installZodEs());
    afterAll(() => z.config({ localeError: undefined }));

    const fail = (schema: z.ZodType, value: unknown) => {
        const r = schema.safeParse(value);
        if (r.success) throw new Error('debía fallar');
        return r.error;
    };

    it.each([
        [z.string().max(10_000), 'x'.repeat(10_001), 'Es demasiado largo: máximo 10.000 caracteres.'],
        [z.string().min(1), '', 'No puede quedar vacío.'],
        [z.string().min(8), 'abc', 'Es demasiado corto: mínimo 8 caracteres.'],
        [z.string().email(), 'maria@empresa', 'Revisa el correo: va como nombre@empresa.com.'],
        [z.string(), undefined, 'Falta este dato.'],
        [z.number().int(), 1.5, 'Debe ser un número entero.'],
        [z.number().max(5), 9, 'El máximo es 5.'],
        [z.enum(['a', 'b']), 'c', 'Elige una de las opciones.'],
        [z.array(z.string()).min(1), [], 'Elige al menos uno.'],
        [z.string().datetime(), 'ayer', 'Revisa la fecha.'],
        [z.object({ a: z.string() }).strict(), { a: 'x', b: 1 }, 'Hay datos que no se reconocen.'],
    ])('%#: dice qué pasa sin inglés ni jerga', (schema, value, message) => {
        expect(fail(schema as z.ZodType, value).issues[0]!.message).toBe(message);
    });

    it('el mensaje propio del esquema manda', () => {
        expect(fail(z.string().min(8, 'Mínimo 8, con un número'), 'abc').issues[0]!.message).toBe('Mínimo 8, con un número');
    });

    it('resume con el nombre del dato y arma el mapa por campo', () => {
        const err = fail(z.object({ password: z.string().min(8), email: z.string().email() }), { password: 'abc', email: 'x' });
        expect(zodErrorSummary(err)).toBe('Contraseña: es demasiado corto: mínimo 8 caracteres.');
        expect(Object.keys(zodErrorMap(err))).toEqual(['password', 'email']);
        expect(zodErrorSummary(fail(z.object({ content: z.string().max(3) }), { content: 'hola' }))).toBe('Es demasiado largo: máximo 3 caracteres.');
    });
});
