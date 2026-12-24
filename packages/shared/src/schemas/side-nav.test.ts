import { describe, expect, it } from 'vitest';

import {
    EMPTY_SIDE_NAV,
    SIDE_NAV_DEFAULT_ITEMS,
    SIDE_NAV_SECTIONS,
    effectiveSideNav,
    hideSideNavItem,
    isEmptySideNav,
    isSideNavStart,
    parseSideNavItem,
    putSideNavLink,
    readSideNavConfig,
    reorderSideNav,
    safeSideNavUrl,
    showSideNavItem,
    sideNavConfigSchema,
    type SideNavConfig,
    type SideNavState,
} from './side-nav';

const cfg = (c: Partial<SideNavConfig>): SideNavConfig => ({ ...EMPTY_SIDE_NAV, ...c });
const link = { id: 'ab12', label: 'Correo', url: 'https://mail.ejemplo.test', icon: null };

describe('menú lateral a gusto (v0.1.528)', () => {
    it('reconoce secciones, listas, tableros y enlaces', () => {
        for (const s of SIDE_NAV_SECTIONS) expect(parseSideNavItem(s)).toEqual({ kind: 'section', section: s });
        expect(parseSideNavItem('list:12')).toEqual({ kind: 'list', id: 12 });
        expect(parseSideNavItem('dashboard:3')).toEqual({ kind: 'dashboard', id: 3 });
        expect(parseSideNavItem('link:ab12')).toEqual({ kind: 'link', id: 'ab12' });
        for (const bad of ['more', 'list:0', 'list:abc', 'link:', 'link:AB12', 'view:2', '', 12, null]) expect(parseSideNavItem(bad)).toBeNull();
    });

    it('sin nada elegido es el de siempre y abre en Listas', () => {
        expect(effectiveSideNav(null)).toEqual({ items: [...SIDE_NAV_DEFAULT_ITEMS], hidden: [], links: [], labels: true, start: 'lists', source: 'default' });
    });

    it('la empresa quita secciones y agrega las suyas; las ven todos', () => {
        const team = cfg({ hidden: ['mywork', 'favorites', 'learn'], added: ['link:ab12', 'dashboard:3'], links: [link], start: 'dashboard:3', labels: false });
        const nav = effectiveSideNav({ own: null, team });
        expect(nav.items).toEqual(['lists', 'dashboards', 'agency', 'agents', 'link:ab12', 'dashboard:3', 'settings', 'platform']);
        expect(nav.hidden).toEqual(['mywork', 'favorites', 'learn']);
        expect(nav).toMatchObject({ labels: false, start: 'dashboard:3', source: 'team' });
    });

    it('la persona cambia el suyo sin perder lo que la empresa suma o quita después', () => {
        // Ana puso Aprende arriba y agregó una lista.
        const own = cfg({
            order: ['learn', 'lists', 'list:7', 'dashboards', 'agency', 'agents', 'settings', 'platform'],
            added: ['list:7'],
            hidden: ['favorites'],
        });
        const before = effectiveSideNav({ own, team: null });
        // «Mi trabajo» no estaba en su orden (una sección nueva): va detrás de Listas, como siempre.
        expect(before.items).toEqual(['learn', 'lists', 'mywork', 'list:7', 'dashboards', 'agency', 'agents', 'settings', 'platform']);
        expect(before.items).not.toContain('favorites');
        // La empresa agrega un enlace: le aparece también a ella.
        const withLink = effectiveSideNav({ own, team: cfg({ added: ['link:ab12'], links: [link] }) });
        expect(withLink.items).toContain('link:ab12');
        // La empresa quita Aprende: Ana sólo lo había movido, así que se le va.
        expect(effectiveSideNav({ own, team: cfg({ hidden: ['learn'] }) }).items).not.toContain('learn');
        // Si lo puso a propósito, se queda.
        const forced = cfg({ added: ['learn'] });
        expect(effectiveSideNav({ own: forced, team: cfg({ hidden: ['learn'] }) }).items).toContain('learn');
    });

    it('Listas, Ajustes y Plataforma no se pueden quitar', () => {
        const nav = effectiveSideNav({ own: cfg({ hidden: ['lists', 'settings', 'platform', 'learn'] }), team: null });
        expect(nav.items).toEqual(expect.arrayContaining(['lists', 'settings', 'platform']));
        expect(nav.hidden).toEqual(['learn']);
        expect(hideSideNavItem({ own: null, team: null }, 'own', 'lists')).toEqual(EMPTY_SIDE_NAV);
    });

    it('un enlace que la empresa borró desaparece también de quien lo movió', () => {
        const own = cfg({ order: ['link:ab12', 'lists'] });
        expect(effectiveSideNav({ own, team: cfg({ added: ['link:ab12'], links: [link] }) }).items[0]).toBe('link:ab12');
        expect(effectiveSideNav({ own, team: cfg({}) }).items).not.toContain('link:ab12');
        expect(effectiveSideNav({ own: cfg({ added: ['link:zz99'] }), team: null }).items).not.toContain('link:zz99');
    });

    it('sólo direcciones web o lugares de la app', () => {
        expect(safeSideNavUrl(' https://ejemplo.test/a?b=1 ')).toBe('https://ejemplo.test/a?b=1');
        expect(safeSideNavUrl('/lists/ventas/records?view=4')).toBe('/lists/ventas/records?view=4');
        for (const bad of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', '//otro.test', '/\\otro.test', 'ejemplo.test', 'https://', 'https://banco.test@otro.test/x', '', null]) {
            expect(safeSideNavUrl(bad)).toBeNull();
        }
    });

    it('el inicio puede ser una sección, una lista o un tablero', () => {
        for (const ok of ['lists', 'mywork', 'list:4', 'dashboard:2']) expect(isSideNavStart(ok)).toBe(true);
        for (const bad of ['settings', 'platform', 'link:ab12', 'nada']) expect(isSideNavStart(bad)).toBe(false);
    });

    it('lo guardado se lee con tolerancia y lo repetido se rechaza', () => {
        expect(readSideNavConfig({})).toEqual(EMPTY_SIDE_NAV);
        expect(readSideNavConfig({ added: ['nada'] })).toBeNull();
        expect(readSideNavConfig('x')).toBeNull();
        expect(sideNavConfigSchema.safeParse({ hidden: ['learn', 'learn'] }).success).toBe(false);
        expect(sideNavConfigSchema.safeParse({ links: [link, link] }).success).toBe(false);
        expect(sideNavConfigSchema.safeParse({ links: [{ ...link, url: 'javascript:alert(1)' }] }).success).toBe(false);
        expect(sideNavConfigSchema.safeParse({ links: [{ ...link, label: '   ' }] }).success).toBe(false);
    });

    it('el editor guarda sólo lo que cambia', () => {
        let state: SideNavState = { own: null, team: cfg({ hidden: ['favorites'], added: ['link:ab12'], links: [link] }) };
        const put = (own: SideNavConfig): void => {
            state = { ...state, own };
        };
        // Quitar algo de la empresa lo oculta; volver a ponerlo no deja rastro.
        put(hideSideNavItem(state, 'own', 'link:ab12'));
        expect(state.own!.hidden).toEqual(['link:ab12']);
        expect(effectiveSideNav(state).hidden).toContain('link:ab12');
        put(showSideNavItem(state, 'own', 'link:ab12'));
        expect(isEmptySideNav(state.own!)).toBe(true);
        // Poner algo que la empresa quitó.
        put(showSideNavItem(state, 'own', 'favorites'));
        expect(state.own!.added).toEqual(['favorites']);
        expect(effectiveSideNav(state).items).toContain('favorites');
        // Un enlace propio: se agrega, se edita y al quitarlo se borra.
        put(putSideNavLink(state, 'own', { id: 'cd34', label: 'Banco', url: 'https://banco.ejemplo.test', icon: 'bank' }));
        put(putSideNavLink(state, 'own', { id: 'cd34', label: 'Mi banco', url: 'https://banco.ejemplo.test', icon: 'bank' }));
        expect(state.own!.links).toHaveLength(1);
        expect(state.own!.added).toEqual(['favorites', 'link:cd34']);
        put(hideSideNavItem(state, 'own', 'link:cd34'));
        expect(state.own!.links).toEqual([]);
        expect(state.own!.hidden).toEqual([]);
        // Mover.
        const flipped = [...effectiveSideNav(state).items].reverse();
        put(reorderSideNav(state, 'own', flipped));
        expect(effectiveSideNav(state).items).toEqual(flipped);
        // La empresa se edita sobre el menú de siempre, sin mirar el de quien edita.
        expect(hideSideNavItem(state, 'team', 'mywork').hidden).toEqual(['favorites', 'mywork']);
    });

    it('lo que se agrega queda con el trabajo, antes de Aprende y Ajustes', () => {
        const team = cfg({ added: ['list:7', 'link:ab12'], links: [link] });
        const items = effectiveSideNav({ own: null, team }).items;
        expect(items.slice(items.indexOf('agents'))).toEqual(['agents', 'list:7', 'link:ab12', 'learn', 'settings', 'platform']);
        // Con un orden propio, también antes del cierre.
        const own = cfg({ order: ['dashboards', 'agents', 'lists', 'list:7', 'link:ab12', 'mywork', 'favorites', 'agency', 'settings', 'learn', 'platform'], added: ['automations'] });
        const mine = effectiveSideNav({ own, team }).items;
        expect(mine.slice(mine.indexOf('agency'))).toEqual(['agency', 'automations', 'settings', 'learn', 'platform']);
    });
});
