import { effectiveSideNav, EMPTY_SIDE_NAV, SIDE_NAV_DEFAULT_ITEMS, SIDE_NAV_SECTIONS, type SideNavSection } from '@imagina-base/shared';
import { describe, expect, it } from 'vitest';

import {
    MORE_KEY,
    SIDE_SECTIONS,
    activeRailKey,
    hiddenSideNav,
    mergeVisibleOrder,
    moveTo,
    normalizeSideNavUrl,
    resolveSideNav,
    sideNavNeeds,
    startRoute,
    type SideNavContext,
} from './sideNav';

const icon = SIDE_SECTIONS.lists.icon;
const lists = new Map([[4, { name: 'Ventas', to: '/lists/ventas/records', prefix: '/lists/ventas', icon }]]);
const dashboards = new Map([[3, { name: 'Resumen', to: '/dashboards/3', prefix: '/dashboards/3', icon }]]);
const ctx = (without: SideNavSection[] = ['agency', 'platform'], maps: Partial<SideNavContext> = { lists, dashboards }): SideNavContext => ({
    available: (s) => !without.includes(s),
    ...maps,
});
const links = [
    { id: 'ab12', label: 'Correo', url: 'https://mail.ejemplo.test/x', icon: null },
    { id: 'cd34', label: 'Por cobrar', url: '/lists/ventas/records?view=4', icon: null },
];

describe('menú lateral a gusto (v0.1.528)', () => {
    it('todas las secciones están en el catálogo', () => {
        for (const s of SIDE_NAV_SECTIONS) expect(SIDE_SECTIONS[s].section).toBe(s);
        for (const s of SIDE_NAV_DEFAULT_ITEMS) expect(SIDE_SECTIONS[s].dataTour).toBe(`rail-${s}`);
    });

    it('se dibuja sólo lo que la persona puede usar', () => {
        const nav = { items: ['lists', 'agency', 'list:4', 'list:99', 'dashboard:3', 'link:ab12', 'link:cd34'], links };
        expect(resolveSideNav(nav, ctx()).map((e) => [e.key, e.label])).toEqual([
            ['lists', 'Listas'],
            ['list:4', 'Ventas'],
            ['dashboard:3', 'Resumen'],
            ['link:ab12', 'Correo'],
            ['link:cd34', 'Por cobrar'],
        ]);
        // Sin permiso de tableros, tampoco el puntual.
        expect(resolveSideNav(nav, ctx(['dashboards'])).map((e) => e.key)).not.toContain('dashboard:3');
        const [out, inside] = resolveSideNav({ items: ['link:ab12', 'link:cd34'], links }, ctx());
        expect(out).toMatchObject({ href: 'https://mail.ejemplo.test/x' });
        expect(inside).toMatchObject({ to: '/lists/ventas/records?view=4' });
    });

    it('una lista que todavía carga guarda su lugar', () => {
        const [entry] = resolveSideNav({ items: ['list:4'], links: [] }, ctx([], {}));
        expect(entry).toMatchObject({ key: 'list:4', pending: true });
    });

    it('«Más» trae lo que se quitó y lo que no viene puesto', () => {
        const nav = effectiveSideNav({ own: { ...EMPTY_SIDE_NAV, hidden: ['learn', 'link:ab12'] }, team: { ...EMPTY_SIDE_NAV, added: ['link:ab12'], links: [links[0]!] } });
        const more = hiddenSideNav(nav, ctx()).map((e) => e.key);
        expect(more).toEqual(['learn', 'automations', 'inbox', 'ideas', 'whatsnew', 'link:ab12']);
        expect(more).not.toContain('agency');
    });

    it('marca lo más específico; lo que se quitó marca «Más»', () => {
        const entries = resolveSideNav({ items: ['lists', 'list:4', 'dashboards', 'settings', 'link:cd34'], links }, ctx());
        expect(activeRailKey('/lists', entries)).toBe('lists');
        expect(activeRailKey('/lists/ventas/records/7', entries)).toBe('list:4');
        expect(activeRailKey('/lists/ventas-2/records', entries)).toBe('lists');
        expect(activeRailKey('/dashboards/3', entries)).toBe('dashboards');
        expect(activeRailKey('/my-work', entries)).toBe(MORE_KEY);
        // Sin elemento propio, la sección de su panel (como siempre).
        expect(activeRailKey('/automations', entries)).toBe('lists');
        expect(activeRailKey('/automations', resolveSideNav({ items: ['lists', 'automations'], links: [] }, ctx()))).toBe('automations');
    });

    it('la app abre donde se eligió y, si no se puede, en Listas', () => {
        expect(startRoute('dashboard:3', ctx())).toBe('/dashboards/3');
        expect(startRoute('mywork', ctx())).toBe('/my-work');
        expect(startRoute('dashboard:99', ctx())).toBe('/lists');
        expect(startRoute('dashboards', ctx(['dashboards']))).toBe('/lists');
        expect(startRoute('dashboard:3', ctx([], {}))).toBeUndefined();
        expect(sideNavNeeds({ items: ['lists', 'dashboard:3'], hidden: ['list:4'] })).toEqual({ lists: true, dashboards: true });
    });

    it('entiende lo que la gente pega', () => {
        const here = { origin: 'https://base.ejemplo.test', pathname: '/' };
        expect(normalizeSideNavUrl('https://base.ejemplo.test/#/lists/ventas/records?view=4', here)).toBe('/lists/ventas/records?view=4');
        expect(normalizeSideNavUrl('#/my-work', here)).toBe('/my-work');
        expect(normalizeSideNavUrl('  mail.ejemplo.test/bandeja ', here)).toBe('https://mail.ejemplo.test/bandeja');
        expect(normalizeSideNavUrl('mail.ejemplo.test:8080/x', here)).toBe('https://mail.ejemplo.test:8080/x');
        expect(normalizeSideNavUrl('http://intranet/x', here)).toBe('http://intranet/x');
        for (const bad of ['', 'correo', 'javascript:alert(1)', 'mailto:a@ejemplo.test', '//otro.test']) expect(normalizeSideNavUrl(bad, here)).toBeNull();
    });

    it('al ordenar no se pierde el lugar de lo que quien ordena no ve', () => {
        expect(moveTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
        expect(moveTo(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
        // La agencia (que no ve) sigue detrás de Tableros.
        expect(mergeVisibleOrder(['lists', 'dashboards', 'agency', 'learn'], ['learn', 'dashboards', 'lists'])).toEqual(['learn', 'dashboards', 'agency', 'lists']);
        expect(mergeVisibleOrder(['agency', 'lists'], ['lists'])).toEqual(['agency', 'lists']);
    });
});
