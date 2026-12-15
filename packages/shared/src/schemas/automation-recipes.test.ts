import { describe, expect, it } from 'vitest';

import { createAutomationSchema } from './automation';
import { automationRecipes } from './automation-recipes';

const f = (id: number, slug: string, label: string, type: string, config?: unknown) => ({ id, slug, label, type, config });
const fields = [
    f(1, 'nombre', 'Nombre', 'text'),
    f(2, 'responsable', 'Responsable', 'user'),
    f(3, 'vencimiento', 'Vencimiento', 'date'),
    f(4, 'estado', 'Estado', 'select', {
        options: [
            { value: 'abierto', label: 'Abierto', group: 'open' },
            { value: 'listo', label: 'Listo', group: 'done' },
            { value: 'anulado', label: 'Anulado', group: 'closed' },
        ],
    }),
];

describe('v0.1.504 (E8) — recetas de automatización según los campos de la lista', () => {
    it('con persona, fecha y estado salen las cinco; cada una es una automatización válida', () => {
        const recipes = automationRecipes(fields);
        expect(recipes.map((r) => r.key)).toEqual(['notify-assigned', 'due-reminder', 'comment-notify', 'finished-notify', 'round-robin']);
        for (const r of recipes) expect(createAutomationSchema.safeParse(r.automation).success, r.key).toBe(true);
    });

    it('el recordatorio es un día ANTES y no avisa de lo terminado (hecho o cerrado)', () => {
        const due = automationRecipes(fields).find((r) => r.key === 'due-reminder')!;
        expect(due.automation.trigger_config).toEqual({ due_field: 'vencimiento', offset_minutes: -1440 });
        expect(due.automation.actions[0]!.condition).toEqual([{ field: 'estado', op: 'nin', value: ['listo', 'anulado'] }]);
        expect(due.automation.actions[0]!.config).toMatchObject({ person_field_ids: [2] });
    });

    it('«terminado» dispara al entrar en un estado hecho o cerrado; el reparto por turno se crea apagado para completarlo', () => {
        const recipes = automationRecipes(fields);
        const fin = recipes.find((r) => r.key === 'finished-notify')!;
        expect(fin.automation.trigger_config).toMatchObject({ match_on_create: false });
        expect(JSON.stringify(fin.automation.trigger_config)).toContain('"value":["listo","anulado"]');
        const rr = recipes.find((r) => r.key === 'round-robin')!;
        expect(rr.ready).toBe(false);
        expect(rr.automation.is_active).toBe(false);
    });

    it('sin campo Persona no hay recetas (todas avisan o asignan a alguien)', () => {
        expect(automationRecipes(fields.filter((x) => x.type !== 'user'))).toEqual([]);
        // Sin fecha ni estado: sólo las que no los necesitan.
        expect(automationRecipes([fields[0]!, fields[1]!]).map((r) => r.key)).toEqual(['notify-assigned', 'comment-notify', 'round-robin']);
    });
});
