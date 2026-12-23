// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';

import { describeSaveError, fieldsWithError, focusFirstFieldError } from './saveErrors';

const FIELDS = [
    { id: 1, slug: 'nombre', label: 'Nombre', position: 5 },
    { id: 2, slug: 'correo', label: 'Correo', position: 2 },
    { id: 3, slug: 'monto', label: 'Monto', position: 1 },
];

describe('saveErrors (v0.1.525)', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('ordena los campos con error como se ven, con el título primero', () => {
        expect(fieldsWithError(FIELDS, { nombre: 'x', correo: 'x', monto: 'x' }, 'nombre').map((f) => f.slug)).toEqual(['nombre', 'monto', 'correo']);
    });

    it('el aviso nombra el campo: puede estar fuera de la pantalla', () => {
        const one = new ApiError('Datos del registro inválidos', 400, 'validation_failed', { correo: 'No es un correo válido.' });
        expect(describeSaveError(one, FIELDS).message).toBe('No se guardó. Revisa «Correo»: No es un correo válido.');
        const two = new ApiError('Datos del registro inválidos', 400, 'validation_failed', { correo: 'a', monto: 'b' });
        expect(describeSaveError(two, FIELDS).message).toBe('No se guardó. Revisa estos campos: Monto, Correo.');
        expect(describeSaveError(new ApiError('Sin permiso', 403, 'forbidden', {}), FIELDS).message).toBe('No se guardó: Sin permiso');
    });

    it('lleva el foco al control del campo, no al botón de su etiqueta', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        document.body.innerHTML = `
            <div><div><label for="field-3">Monto</label><button id="historial">h</button></div><div><input id="monto" /></div></div>
            <div><div><label for="field-2">Correo</label></div><div><input id="correo" /></div></div>`;
        expect(focusFirstFieldError(document.body, FIELDS, { correo: 'x', monto: 'x' })).toBe(true);
        expect(document.activeElement?.id).toBe('monto');
        expect(scroll).toHaveBeenCalled();
    });

    it('si el campo no está en pantalla, no inventa', () => {
        expect(focusFirstFieldError(document.body, FIELDS, { correo: 'x' })).toBe(false);
    });
});
