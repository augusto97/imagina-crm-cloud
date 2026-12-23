import { describe, expect, it } from 'vitest';

import { decodeText } from './readTextFile';

describe('decodeText', () => {
    it('lee UTF-8, con y sin marca inicial', () => {
        const utf8 = new TextEncoder().encode('Nombre;Ciudad\nJosé Muñoz;Bogotá');
        expect(decodeText(utf8)).toBe('Nombre;Ciudad\nJosé Muñoz;Bogotá');
        expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe('Nombre;Ciudad\nJosé Muñoz;Bogotá');
    });

    it('un CSV de Excel en Windows (Windows-1252) conserva tildes, eñes y el signo €', () => {
        // «José Muñoz €» como lo guarda Excel.
        const bytes = Uint8Array.from([0x4a, 0x6f, 0x73, 0xe9, 0x20, 0x4d, 0x75, 0xf1, 0x6f, 0x7a, 0x20, 0x80]);
        expect(decodeText(bytes)).toBe('José Muñoz €');
    });

    it('«Texto Unicode» de Excel (UTF-16 con marca)', () => {
        expect(decodeText(Uint8Array.from([0xff, 0xfe, 0x4e, 0x00, 0xf1, 0x00]))).toBe('Nñ');
    });
});
