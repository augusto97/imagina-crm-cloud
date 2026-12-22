import { describe, expect, it } from 'vitest';

import { unknownVariables } from './unknownVariables';

const KNOWN = ['nombre', 'correo', 'valor'];

describe('variables que no existen en la lista', () => {
    it('encuentra las sueltas que no son un campo, con o sin formato', () => {
        expect(unknownVariables('Hola {{nombre}}, tu correo es {{ correo_cliente }}', KNOWN, 'record_created')).toEqual(['correo_cliente']);
        expect(unknownVariables('{{valor|moneda}} {{total|moneda}} {{before.etapa}} {{total}}', KNOWN, 'record_updated')).toEqual(['total', 'etapa']);
    });

    it('no opina de las compuestas (dependen del disparador y de los pasos)', () => {
        expect(unknownVariables('{{cita.inicio}} {{responsable.email}} {{webhook}} {{date.today|larga}} {{respuestas.pago.url}}', KNOWN, 'record_created')).toEqual([]);
    });

    it('con un webhook, una palabra suelta puede ser un dato que llegó', () => {
        expect(unknownVariables('{{telefono}}', KNOWN, 'incoming_webhook')).toEqual([]);
    });
});
