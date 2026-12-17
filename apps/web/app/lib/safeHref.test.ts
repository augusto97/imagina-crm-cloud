import { describe, expect, it } from 'vitest';
import { sanitizeHref } from './safeHref';
import { sanitizeHref as fromSanitize } from './sanitize';

/**
 * SEC — React no bloquea `javascript:` en un `href`. Los botones de la ficha
 * (que pueden tomar el destino de un campo que escribe un cliente), la imagen
 * con enlace del portal y la de los tableros (también en su enlace público)
 * pasan por aquí.
 */
describe('sanitizeHref', () => {
    it('deja pasar http(s), mailto, tel y las rutas relativas', () => {
        expect(sanitizeHref('https://acme.co/a?b=c:d')).toBe('https://acme.co/a?b=c:d');
        expect(sanitizeHref('  http://acme.co  ')).toBe('http://acme.co');
        expect(sanitizeHref('mailto:ana@acme.co')).toBe('mailto:ana@acme.co');
        expect(sanitizeHref('tel:+573001112233')).toBe('tel:+573001112233');
        expect(sanitizeHref('/lists/ventas/records/1')).toBe('/lists/ventas/records/1');
        expect(sanitizeHref('#frag:x')).toBe('#frag:x');
        expect(sanitizeHref('?q=a:b')).toBe('?q=a:b');
    });

    it('cualquier otro esquema queda inerte', () => {
        for (const bad of [
            'javascript:alert(1)',
            'JavaScript:alert(1)',
            '  javascript:alert(document.cookie)',
            'java\tscript:alert(1)',
            'java\nscript:alert(1)',
            '\u0001javascript:alert(1)',
            'data:text/html,<script>alert(1)</script>',
            'vbscript:msgbox(1)',
            'file:///etc/passwd',
        ]) {
            expect(sanitizeHref(bad)).toBe('#');
        }
    });

    it('vacío o nulo → #, y `sanitize.ts` exporta la misma función', () => {
        expect(sanitizeHref('')).toBe('#');
        expect(sanitizeHref(null)).toBe('#');
        expect(sanitizeHref(undefined)).toBe('#');
        expect(fromSanitize).toBe(sanitizeHref);
    });
});
