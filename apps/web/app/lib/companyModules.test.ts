import { describe, expect, it } from 'vitest';
import type { CompanyModule, ListSuggestion } from '@imagina-base/shared';

import { IDEAS } from '@/admin/ideas/catalog';
import { ideaModules, visibleIdeas } from '@/admin/ideas/modules';
import { LEARN_MODULES } from '@/admin/learn/content/registry';
import { LEARN_TOPIC_MODULE } from '@/admin/learn/useLearnVisibility';
import { groupedListSettingsSections, listSectionModule } from '@/admin/lists/listSettingsSections';
import { usefulSuggestions } from '@/admin/records/suggestions/suggestionsModel';
import { resolveSettingsSection, settingsSectionGroups } from '@/cloud/settingsSections';

/** v0.1.529 (ADR-S134) — lo que la empresa no usa deja de ofrecerse, sin cerrar ninguna puerta. */
const offOf =
    (...mods: CompanyModule[]) =>
    (m: CompanyModule): boolean =>
        mods.includes(m);

const ids = (moduleOff?: (m: CompanyModule) => boolean, keep?: string): string[] =>
    settingsSectionGroups({ isAdmin: true, canManageForms: true, moduleOff, keep }).flatMap((g) => g.items.map((i) => i.id));

describe('Ajustes con módulos apagados', () => {
    it('«Módulos» es del administrador', () => {
        expect(ids()).toContain('modulos');
        expect(settingsSectionGroups({ isAdmin: false }).flatMap((g) => g.items.map((i) => i.id))).not.toContain('modulos');
    });

    it('esconde la sección del módulo apagado, y sólo ésa', () => {
        const all = ids();
        expect(ids(offOf('widgets'))).toEqual(all.filter((i) => i !== 'widgets'));
        expect(ids(offOf('ai'))).toEqual(all.filter((i) => i !== 'asistente'));
        expect(ids(offOf('booking'))).toEqual(all.filter((i) => i !== 'calendario'));
    });

    it('«Portal y formularios» sirve a los dos: se va cuando no se usa ninguno', () => {
        expect(ids(offOf('portal'))).toContain('portal');
        expect(ids(offOf('forms'))).toContain('portal');
        expect(ids(offOf('portal', 'forms'))).not.toContain('portal');
    });

    it('un enlace directo abre la sección aunque su módulo esté apagado', () => {
        const groups = settingsSectionGroups({ isAdmin: true, moduleOff: offOf('widgets'), keep: 'widgets' });
        expect(resolveSettingsSection(groups, 'widgets')).toBe('widgets');
    });
});

describe('la configuración de una lista', () => {
    it('cada sección de un módulo se va con el suyo; las de la lista, nunca', () => {
        const off = offOf('shop', 'helpdesk');
        const shown = groupedListSettingsSections((id) => {
            const mod = listSectionModule(id);
            return mod === null || !off(mod);
        }).flatMap((g) => g.sections.map((s) => s.id));
        expect(shown).not.toContain('tienda');
        expect(shown).not.toContain('correo');
        expect(shown).not.toContain('sla');
        expect(shown).toEqual(expect.arrayContaining(['campos', 'general', 'permisos', 'compartir', 'formularios', 'agenda']));
    });
});

describe('ideas', () => {
    it('sin nada apagado están todas', () => {
        expect(visibleIdeas(IDEAS, offOf())).toHaveLength(IDEAS.length);
    });

    it('sale de lo que la idea arma: apagar las citas no quita los recordatorios por fecha', () => {
        const without = visibleIdeas(IDEAS, offOf('booking'));
        expect(IDEAS.length - without.length).toBe(IDEAS.filter((i) => i.plan.kind === 'go' && i.plan.to === 'list:agenda').length);
        expect(without.some((i) => i.category === 'agenda')).toBe(true);
    });

    it('sin automatizaciones no queda ninguna que las necesite', () => {
        expect(visibleIdeas(IDEAS, offOf('automations')).every((i) => i.plan.kind !== 'automations')).toBe(true);
    });

    it('cada idea que lleva a la configuración de una lista sabe de qué módulo es', () => {
        for (const i of IDEAS) if (i.plan.kind === 'go' && i.plan.to.startsWith('list:')) expect(ideaModules(i), i.id).not.toHaveLength(0);
    });
});

describe('centro de aprendizaje', () => {
    it('los temas ligados a un módulo existen (si uno cambia de nombre, se entera aquí)', () => {
        const topics = new Set(LEARN_MODULES.map((m) => m.id));
        expect(Object.keys(LEARN_TOPIC_MODULE).filter((id) => !topics.has(id))).toEqual([]);
    });
});

describe('sugerencias de una lista', () => {
    const s = (over: Partial<ListSuggestion>): ListSuggestion => ({
        key: 'k',
        source: 'rules',
        category: 'view',
        title: 't',
        why: 'w',
        action: { type: 'link', label: 'Abrir', href: '/lists/a/edit' },
        preview: null,
        status: 'new',
        applied: null,
        ...over,
    });

    it('no sugiere armar lo que no se usa, y conserva lo ya aplicado', () => {
        const items = [
            s({ key: 'vista' }),
            s({ key: 'auto', category: 'automation' }),
            s({ key: 'auto-hecha', category: 'automation', status: 'applied' }),
            s({ key: 'tablero', category: 'dashboard' }),
            s({ key: 'form', category: 'share', action: { type: 'link', label: 'Crear', href: '/lists/a/edit?s=formularios' } }),
        ];
        expect(usefulSuggestions(items, offOf('automations', 'dashboards', 'forms')).map((x) => x.key)).toEqual(['vista', 'auto-hecha']);
        expect(usefulSuggestions(items, offOf())).toHaveLength(5);
    });
});
