import { describe, expect, it } from 'vitest';
import {
    LIST_ACCESS_LEVELS,
    LIST_ACCESS_LEVEL_PERMS,
    accessNoticeText,
    accessSourceText,
    accessSummaryText,
    cutGuestAccessSchema,
    guestShareIssueText,
    listAccessLevelOf,
    setPersonAccessSchema,
    withListAccessLevel,
} from './access-review';

describe('revisión de accesos — niveles', () => {
    it('cada nivel se reconoce a sí mismo, y una combinación propia no es ninguno', () => {
        for (const id of LIST_ACCESS_LEVELS) expect(listAccessLevelOf(LIST_ACCESS_LEVEL_PERMS[id])).toBe(id);
        expect(listAccessLevelOf({ view: 'assigned', create: true, edit: 'assigned', delete: 'none' })).toBeNull();
        expect(listAccessLevelOf(null)).toBeNull();
    });

    it('cambiar el nivel conserva lo escondido y lo de sólo lectura', () => {
        const before = { view: 'none' as const, create: false, edit: 'none' as const, delete: 'none' as const, fields_hidden: ['salario'], readonly_field_ids: [7] };
        expect(withListAccessLevel(before, 'full')).toEqual({ view: 'all', create: true, edit: 'all', delete: 'all', fields_hidden: ['salario'], readonly_field_ids: [7] });
        expect(withListAccessLevel(undefined, 'read')).toEqual({ view: 'all', create: false, edit: 'none', delete: 'none', fields_hidden: [] });
    });
});

describe('revisión de accesos — textos', () => {
    it('resume un acceso en una línea', () => {
        expect(accessSummaryText({ view: 'all', create: true, edit: 'own', delete: 'none' })).toBe('Ve todo · crea · edita lo suyo');
        expect(accessSummaryText({ view: 'none', create: false, edit: 'none', delete: 'none' })).toBe('Sin acceso');
    });

    it('dice de dónde sale', () => {
        expect(accessSourceText({ kind: 'role', name: 'Agente', configured: false })).toBe('Por su rol Agente');
        expect(accessSourceText({ kind: 'role', name: 'Agente', configured: true })).toBe('Por su rol Agente, ajustado en esta lista');
        expect(accessSourceText({ kind: 'teams', teams: [{ id: 1, name: 'Ventas' }] })).toBe('Por el equipo Ventas');
        expect(accessSourceText({ kind: 'teams', teams: [{ id: 1, name: 'Ventas' }, { id: 2, name: 'Bogotá' }] })).toBe('Por sus equipos: Ventas, Bogotá');
    });

    it('avisos en singular y plural', () => {
        expect(accessNoticeText({ kind: 'guest_whole_list', list_id: 1, list_name: 'Clientes', people: 3, editors: 0 })).toBe('3 personas de afuera ven la lista entera «Clientes»');
        expect(accessNoticeText({ kind: 'guest_whole_list', list_id: 1, list_name: 'Clientes', people: 1, editors: 1 })).toBe('1 persona de afuera ve la lista entera «Clientes» y puede cambiarla');
        expect(accessNoticeText({ kind: 'guest_whole_list', list_id: 1, list_name: 'Clientes', people: 3, editors: 1 })).toBe('3 personas de afuera ven la lista entera «Clientes» (1 puede cambiarla)');
        expect(accessNoticeText({ kind: 'shares_dead', who: 'Ana', reason: 'gone', records: 4 })).toBe('Ana ya no está en el equipo y 4 registros que compartió dejaron de abrir');
        expect(accessNoticeText({ kind: 'shares_dead', who: null, reason: 'gone', records: 1 })).toBe('1 registro compartido dejó de abrir: quien lo compartió ya no está');
        expect(accessNoticeText({ kind: 'tokens_idle', tokens: 1 })).toBe('Un token de la API lleva más de 90 días sin usarse');
    });

    it('explica un registro que ya no abre', () => {
        expect(guestShareIssueText('sharer_gone', 'Ana')).toBe('Ya no abre: Ana ya no está en el equipo');
        expect(guestShareIssueText('sharer_gone', null)).toBe('Ya no abre: quien lo compartió ya no está en el equipo');
        expect(guestShareIssueText('sharer_cannot_edit', 'Ana')).toBe('Hoy sólo comenta: Ana ya no puede editarlo');
    });
});

describe('revisión de accesos — lo que se manda', () => {
    it('un recorte de invitados nunca sube a «editar»', () => {
        const items = [{ kind: 'record', share_id: 4 }];
        expect(cutGuestAccessSchema.safeParse({ action: 'lower', level: 'view', items }).success).toBe(true);
        expect(cutGuestAccessSchema.safeParse({ action: 'lower', level: 'edit', items }).success).toBe(false);
        expect(cutGuestAccessSchema.safeParse({ action: 'remove', items: [] }).success).toBe(false);
        expect(cutGuestAccessSchema.safeParse({ action: 'remove', items: [{ kind: 'record', share_id: -1 }] }).success).toBe(false);
    });

    it('el acceso de una persona es un nivel conocido o heredar', () => {
        expect(setPersonAccessSchema.safeParse({ list_ids: [1], access: 'inherit' }).success).toBe(true);
        expect(setPersonAccessSchema.safeParse({ list_ids: [1], access: 'admin' }).success).toBe(false);
        expect(setPersonAccessSchema.safeParse({ list_ids: [], access: 'none' }).success).toBe(false);
    });
});
