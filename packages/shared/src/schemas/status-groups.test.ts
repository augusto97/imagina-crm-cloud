import { describe, expect, it } from 'vitest';

import { doneRuleFor, isDoneValue } from './dependency';
import { fieldConfigSchemas } from './field';
import { finishedStatusValues, optionStatusGroup, pickStatusField, statusMoves } from './notifications';

const select = (id: number, label: string, options: Array<Record<string, unknown>>) => ({
    id,
    slug: label.toLowerCase(),
    label,
    type: 'select',
    config: { options },
});

describe('v0.1.502 (A17) — estados con grupo: abierto, hecho o cerrado', () => {
    it('sin grupo elegido, la etiqueta decide como antes (y lo perdido o cancelado va a «cerrado»)', () => {
        expect(optionStatusGroup({ value: 'nuevo', label: 'Nuevo' })).toBe('open');
        expect(optionStatusGroup({ value: 'ganado', label: 'Ganado' })).toBe('done');
        expect(optionStatusGroup({ value: 'perdido', label: 'Perdido' })).toBe('closed');
        expect(optionStatusGroup({ value: 'x', label: 'Cancelado' })).toBe('closed');
        expect(optionStatusGroup({ value: 'cerrado', label: 'Cerrado' })).toBe('done');
    });

    it('el grupo elegido manda sobre la etiqueta: «Pagado» puede ser hecho y «Cerrado» puede seguir abierto', () => {
        expect(optionStatusGroup({ value: 'p', label: 'Al día', group: 'done' })).toBe('done');
        expect(optionStatusGroup({ value: 'c', label: 'Cerrado', group: 'open' })).toBe('open');
        expect(optionStatusGroup({ value: 'c', label: 'Nuevo', group: 'basura' })).toBe('open');
    });

    it('lo terminado son los grupos hecho y cerrado, y la regla de «terminado» lo usa', () => {
        const status = select(5, 'Estado', [
            { value: 'al_dia', label: 'Al día', group: 'open' },
            { value: 'vencido', label: 'Vencido', group: 'open' },
            { value: 'pagado', label: 'Facturado', group: 'done' },
            { value: 'suspendido', label: 'Suspendido', group: 'closed' },
        ]);
        expect(finishedStatusValues(status)).toEqual(['pagado', 'suspendido']);
        const rule = doneRuleFor([status]);
        expect(rule).toEqual({ fieldId: 5, slug: 'estado', values: ['pagado', 'suspendido'] });
        expect(isDoneValue(rule, 'pagado')).toBe(true);
        expect(isDoneValue(rule, 'al_dia')).toBe(false);
    });

    it('el campo con grupos es el estado aunque otro select se llame «Etapa» o vaya primero', () => {
        const prioridad = select(1, 'Prioridad', [{ value: 'alta', label: 'Alta' }]);
        const etapa = select(2, 'Etapa', [{ value: 'a', label: 'A' }]);
        const cobro = select(3, 'Cobro', [{ value: 'ok', label: 'Ok', group: 'done' }, { value: 'no', label: 'Pendiente', group: 'open' }]);
        expect(pickStatusField([prioridad, etapa, cobro])?.id).toBe(3);
        // Sin grupos en ninguno: como antes (el que se llama estado/etapa).
        expect(pickStatusField([prioridad, etapa])?.id).toBe(2);
    });

    it('«siguiente» va a la opción que sigue y el ✓ a la primera «hecho» (o «cerrado» si no hay)', () => {
        const status = select(5, 'Estado', [
            { value: 'nuevo', label: 'Nuevo' },
            { value: 'curso', label: 'En curso' },
            { value: 'hecho', label: 'Hecho' },
        ]);
        expect(statusMoves(status, 'nuevo')).toEqual({ next: 'curso', done: 'hecho' });
        expect(statusMoves(status, 'hecho')).toEqual({ next: null, done: 'hecho' });
        expect(statusMoves(status, null)).toEqual({ next: 'nuevo', done: 'hecho' });
        const soloCerrado = select(6, 'Estado', [{ value: 'a', label: 'Abierto' }, { value: 'x', label: 'Descartado' }]);
        expect(statusMoves(soloCerrado, 'a').done).toBe('x');
        expect(statusMoves(select(7, 'Estado', [{ value: 'a', label: 'A' }]), 'a').done).toBeNull();
    });

    it('el grupo se guarda con la opción (Zod no lo descarta) y uno inválido se rechaza', () => {
        const ok = fieldConfigSchemas.select.parse({ options: [{ value: 'h', label: 'Hecho', group: 'done' }] });
        expect(ok.options[0]?.group).toBe('done');
        expect(() => fieldConfigSchemas.select.parse({ options: [{ value: 'h', label: 'Hecho', group: 'listo' }] })).toThrow();
    });
});
