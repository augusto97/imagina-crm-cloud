import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { AUDIT_ACTIONS } from './auditActions';

/**
 * La bitácora del servidor es la fuente de verdad de las acciones. Una que no
 * tenga frase aquí se le muestra a la persona con su clave («trash.purge»).
 */
const SERVICE = resolve(__dirname, '../../../../api/src/audit/audit.service.ts');

describe('AUDIT_ACTIONS', () => {
    const source = readFileSync(SERVICE, 'utf8');
    const actions = [...source.slice(0, source.indexOf('@Injectable')).matchAll(/\|\s*'([a-z0-9_]+\.[a-z0-9_]+)'/g)].map((m) => m[1]!);

    it('lee las acciones del servidor', () => {
        expect(actions.length).toBeGreaterThan(200);
    });

    it('toda acción del servidor tiene su frase', () => {
        expect(actions.filter((a) => !AUDIT_ACTIONS[a])).toEqual([]);
    });
});
