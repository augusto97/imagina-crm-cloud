import { describe, expect, it } from 'vitest';

import { SEND_ID_RE, sendIdKeeper } from './send-id';

describe('clave de envío', () => {
    it('repite la clave mientras el contenido sea el mismo', () => {
        let n = 0;
        const k = sendIdKeeper(() => `clave-numero-${String(++n).padStart(6, '0')}`);
        const a = k.idFor('{"a":1}');
        expect(a).toMatch(SEND_ID_RE);
        expect(k.idFor('{"a":1}')).toBe(a);
        // Cambió una respuesta: es otro envío.
        const b = k.idFor('{"a":2}');
        expect(b).not.toBe(a);
        k.reset();
        expect(k.idFor('{"a":2}')).not.toBe(b);
    });
});
