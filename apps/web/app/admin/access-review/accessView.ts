import type { AccessGuest, AccessGuestFilter, AccessGuestItem, AccessNotice, AccessReviewList, AccessSubjectKind } from '@imagina-base/shared';

import { __, _n, sprintf } from '@/lib/i18n';

/** Lo que se mira, en la dirección: así se comparte y sobrevive a recargar. */
export type AccessTab = 'people' | 'guests' | 'outside';
export interface AccessPlace {
    tab: AccessTab;
    subject: { kind: AccessSubjectKind; id: string } | null;
    /** En «Tu equipo»: sólo quienes llevan mucho sin entrar. */
    peopleIdle: boolean;
    guestFilter: AccessGuestFilter;
    /** Sólo invitados con algo de esta lista. */
    guestList: number | null;
}

const TAB_PARAM: Record<AccessTab, string> = { people: 'personas', guests: 'invitados', outside: 'afuera' };
const SUBJECT_PARAM: Record<AccessSubjectKind, string> = { person: 'persona', team: 'equipo', role: 'rol' };
const FILTER_PARAM: Record<AccessGuestFilter, string> = { all: '', whole_list: 'listas', dead: 'cerrados', idle: 'sin-entrar' };

export function readPlace(params: URLSearchParams): AccessPlace {
    const subject = (Object.keys(SUBJECT_PARAM) as AccessSubjectKind[]).flatMap((kind) => {
        const id = params.get(SUBJECT_PARAM[kind]);
        return id ? [{ kind, id }] : [];
    })[0];
    const tab = (Object.keys(TAB_PARAM) as AccessTab[]).find((t) => TAB_PARAM[t] === params.get('ver')) ?? 'people';
    const list = Number(params.get('lista'));
    return {
        tab: subject ? 'people' : tab,
        subject: subject ?? null,
        peopleIdle: tab === 'people' && !subject && params.get('filtro') === FILTER_PARAM.idle,
        guestFilter: (Object.keys(FILTER_PARAM) as AccessGuestFilter[]).find((f) => tab === 'guests' && f !== 'all' && FILTER_PARAM[f] === params.get('filtro')) ?? 'all',
        guestList: Number.isInteger(list) && list > 0 ? list : null,
    };
}

export function placeParams(place: Partial<AccessPlace>): Record<string, string> {
    const out: Record<string, string> = { s: 'accesos' };
    if (place.subject) out[SUBJECT_PARAM[place.subject.kind]] = place.subject.id;
    else if (place.tab && place.tab !== 'people') out.ver = TAB_PARAM[place.tab];
    if (place.peopleIdle && !place.subject) out.filtro = FILTER_PARAM.idle;
    if (place.tab === 'guests' && place.guestFilter && place.guestFilter !== 'all') out.filtro = FILTER_PARAM[place.guestFilter];
    if (place.tab === 'guests' && place.guestList) out.lista = String(place.guestList);
    return out;
}

/** El enlace a la revisión de una persona (Ajustes → Miembros). */
export function accessReviewHref(place: Partial<AccessPlace> = {}): string {
    return `/settings?${new URLSearchParams(placeParams(place))}`;
}

const who = (people: number): string => (people === 1 ? __('Ver quién es') : __('Ver quiénes son'));

/** A dónde lleva cada aviso: el lugar donde se arregla. */
export function noticeTarget(n: AccessNotice): { place?: Partial<AccessPlace>; href?: string; label: string } {
    switch (n.kind) {
        case 'guest_whole_list':
            return { place: { tab: 'guests', guestFilter: 'whole_list', guestList: n.list_id }, label: who(n.people) };
        case 'shares_dead':
            return { place: { tab: 'guests', guestFilter: 'dead' }, label: __('Ver cuáles') };
        case 'guests_idle':
            return { place: { tab: 'guests', guestFilter: 'idle' }, label: who(n.people) };
        case 'tokens_idle':
            return { place: { tab: 'outside' }, label: __('Ver los tokens') };
        case 'public_contact':
            return { href: `/lists/${n.list_slug}/edit?s=compartir`, label: __('Elegir los campos') };
        case 'members_idle':
            return { place: { tab: 'people', peopleIdle: true }, label: who(n.people) };
    }
}

// ─────────── Matriz ───────────

export function hasAccess(l: AccessReviewList): boolean {
    return l.view !== 'none' || l.create || l.shared_records > 0;
}

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export type MatrixFilter = 'all' | 'visible' | 'exceptions';

export function filterLists(lists: readonly AccessReviewList[], q: string, only: MatrixFilter): AccessReviewList[] {
    const needle = fold(q.trim());
    return lists.filter((l) => {
        if (needle !== '' && !fold(l.name).includes(needle)) return false;
        if (only === 'visible') return hasAccess(l);
        if (only === 'exceptions') return l.source.kind === 'person' || l.source.kind === 'teams' || l.hidden_fields.length > 0 || l.readonly_fields.length > 0;
        return true;
    });
}

// ─────────── Invitados: qué se eligió ───────────

export const listKey = (userId: number, listId: number): string => `l:${userId}:${listId}`;
export const recordKey = (shareId: number): string => `r:${shareId}`;

/** Las claves de los accesos que se VEN de un invitado (lo que marca «elegir todo lo suyo»). */
export function guestKeys(g: AccessGuest): string[] {
    return [...g.lists.map((l) => listKey(g.user_id, l.list_id)), ...g.records.map((r) => recordKey(r.share_id))];
}

export function selectionItems(keys: Iterable<string>): AccessGuestItem[] {
    return [...keys].map((k): AccessGuestItem => {
        const [kind, a, b] = k.split(':');
        return kind === 'l' ? { kind: 'list', user_id: Number(a), list_id: Number(b) } : { kind: 'record', share_id: Number(a) };
    });
}

/** «3 accesos», para los botones y las confirmaciones. */
export function countAccesses(n: number): string {
    return sprintf(_n('%d acceso', '%d accesos', n), n);
}
