import { describe, expect, it } from 'vitest';

import { cleanFieldConfig, newOptionRow, pasteOptions, readOptionRows, renameOption, writeOptionRows, type OptionRow } from '@/lib/fieldOptions';

const saved = (value: string, label: string): OptionRow => ({ value, label, color: null, group: null, draft: false });
const draft = (label = '', value = ''): OptionRow => ({ ...newOptionRow(false), label, value });

/** Escribe una etiqueta letra por letra, como en el editor. */
function type(rows: OptionRow[], index: number, text: string): OptionRow[] {
    let out = rows;
    for (let i = 1; i <= text.length; i++) out = renameOption(out, index, text.slice(0, i));
    return out;
}

describe('v0.1.525 — opciones de una selección', () => {
    it('renombrar una opción GUARDADA nunca cambia su valor interno (los registros la siguen teniendo)', () => {
        const rows = [saved('vencido', 'Vencido'), saved('al_dia', 'Al día')];
        expect(renameOption(rows, 0, 'En mora')[0]).toMatchObject({ value: 'vencido', label: 'En mora' });
        // Borrar la etiqueta entera y escribir otra, tampoco.
        expect(type(renameOption(rows, 0, ''), 0, 'En mora')[0]).toMatchObject({ value: 'vencido', label: 'En mora' });
    });

    it('una opción nueva sigue a su etiqueta hasta que alguien toca el valor', () => {
        const rows = type([saved('activo', 'Activo'), draft()], 1, 'En pausa');
        expect(rows[1]).toMatchObject({ value: 'en_pausa', label: 'En pausa' });
        const touched = rows.map((r, i) => (i === 1 ? { ...r, value: 'pausa' } : r));
        expect(renameOption(touched, 1, 'Detenido')[1]).toMatchObject({ value: 'pausa' });
        // Sin chocar con las que ya están.
        expect(type([saved('activo', 'Activo'), draft()], 1, 'Activo')[1]).toMatchObject({ value: 'activo_2' });
    });

    it('la marca de «nueva» sobrevive en el editor y no viaja al guardar', () => {
        const config = { options: writeOptionRows([saved('a', 'A'), draft('Bé', 'be')]) };
        expect(readOptionRows(config).map((o) => o.draft)).toEqual([false, true]);
        expect(cleanFieldConfig('select', config)).toEqual({ ok: true, config: { options: [{ value: 'a', label: 'A' }, { value: 'be', label: 'Bé' }] } });
    });

    it('al guardar ignora las nuevas vacías y avisa con palabras si una guardada quedó sin nombre', () => {
        const blank = cleanFieldConfig('select', { options: writeOptionRows([saved('a', 'A'), draft('   '), draft()]) });
        expect(blank).toEqual({ ok: true, config: { options: [{ value: 'a', label: 'A' }] } });
        const nameless = cleanFieldConfig('select', { options: writeOptionRows([saved('vencido', ' ')]) });
        expect(nameless).toMatchObject({ ok: false });
        expect(nameless.ok ? '' : nameless.message).toContain('«vencido»');
    });

    it('un nombre sin letras igual recibe un valor, y ninguno se repite', () => {
        const res = cleanFieldConfig('multi_select', { options: writeOptionRows([draft('🔥'), draft('⭐'), saved('opcion', 'Vieja')]) });
        expect(res.ok && (res.config.options as Array<{ value: string }>).map((o) => o.value)).toEqual(['opcion_2', 'opcion_3', 'opcion']);
    });

    it('conserva color y grupo, y no toca otros tipos', () => {
        const options = [{ value: 'a', label: 'A', color: 'green', group: 'done' }];
        expect(cleanFieldConfig('select', { options, default_value: { kind: 'fixed' } })).toEqual({ ok: true, config: { options, default_value: { kind: 'fixed' } } });
        const number = { precision: 2 };
        expect(cleanFieldConfig('number', number)).toEqual({ ok: true, config: number });
    });

    it('pegar varias líneas crea una opción por línea, sin repetir', () => {
        const res = pasteOptions([saved('cali', 'Cali'), draft()], 1, 'Bogotá\tCundinamarca\r\nCALI\r\n\r\nPasto\nbogota', false);
        expect(res?.rows.map((r) => [r.label, r.value, r.draft])).toEqual([
            ['Cali', 'cali', false],
            ['Bogotá', 'bogota', true],
            ['Pasto', 'pasto', true],
        ]);
        expect(res?.focus).toBe(2);
        // Una sola línea se pega como texto; sobre una opción escrita, se agregan debajo.
        expect(pasteOptions([draft()], 0, 'Bogotá', false)).toBeNull();
        expect(pasteOptions([saved('a', 'A'), saved('z', 'Z')], 0, 'B\nC', true)?.rows.map((r) => r.label)).toEqual(['A', 'B', 'C', 'Z']);
    });
});
