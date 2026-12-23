import { describe, expect, it } from 'vitest';

import type { ActivityEntity } from '@/types/activity';
import type { CommentEntity } from '@/types/comment';

import { buildFeed, dayLabel, groupByDay, netChanges } from './activityFeedModel';

const at = (min: number): string => new Date(Date.UTC(2026, 9, 1, 12, 0) + min * 60_000).toISOString();
const act = (id: number, min: number, user: number | null, action = 'record_updated'): ActivityEntity => ({
    id, list_id: 1, record_id: 1, user_id: user, user_name: user ? `U${user}` : null, action, changes: {}, created_at: at(min),
});
const com = (id: number, min: number): CommentEntity => ({
    id, list_id: 1, record_id: 1, user_id: 1, parent_id: null, content: 'hola', metadata: {}, created_at: at(min), updated_at: at(min),
});

describe('feed de actividad de la ficha', () => {
    it('junta las ediciones seguidas de la misma persona y corta con otra persona o un comentario', () => {
        const feed = buildFeed([com(9, 5)], [act(1, 0, 1), act(2, 2, 1), act(3, 4, 2), act(4, 6, 1), act(5, 30, 1), act(6, 7, null, 'comment.created')], 'all');
        // De lo más nuevo a lo más viejo; el log del comentario no se duplica.
        expect(feed.map((i) => (i.kind === 'comment' ? `c${i.comment.id}` : i.entries.map((e) => e.id).join('+')))).toEqual(['5', '4', 'c9', '3', '2+1']);
    });

    it('filtra por comentarios o por cambios', () => {
        expect(buildFeed([com(9, 5)], [act(1, 0, 1)], 'comments').map((i) => i.kind)).toEqual(['comment']);
        expect(buildFeed([com(9, 5)], [act(1, 0, 1)], 'changes').map((i) => i.kind)).toEqual(['activity']);
    });

    it('las respuestas no son entradas sueltas: van dentro de su raíz', () => {
        const reply = { ...com(10, 8), parent_id: 9 };
        const orphan = { ...com(11, 9), parent_id: 99 };
        const feed = buildFeed([com(9, 5), reply, orphan], [], 'comments');
        expect(feed.map((i) => (i.kind === 'comment' ? i.comment.id : 0))).toEqual([11, 9]);
    });

    it('agrupa por día con "Hoy" y "Ayer"', () => {
        const now = Date.UTC(2026, 9, 1, 15, 0);
        expect(dayLabel(now - 3_600_000, now)).toBe('Hoy');
        expect(dayLabel(now - 86_400_000, now)).toBe('Ayer');
        const days = groupByDay(buildFeed([], [act(1, 0, 1), act(2, -3 * 24 * 60, 1)], 'all'), now);
        expect(days.map((d) => d.items.length)).toEqual([1, 1]);
    });
});

describe('netChanges — lo que quedó de varias ediciones seguidas', () => {
    const ch = (label: string, from: unknown, to: unknown, description = false) => ({ label, field: undefined, from, to, ...(description ? { description } : {}) });

    it('va del primer valor al último', () => {
        expect(netChanges([ch('Horas', 2, 3), ch('Horas', 1, 2)]).kept).toEqual([ch('Horas', 1, 3)]);
    });

    it('un valor que volvió al principio se cuenta aparte', () => {
        const r = netChanges([ch('Horas', 1260, 1200), ch('Estado', 'a', 'b'), ch('Horas', 1200, 1260)]);
        expect(r.undone.map((c) => c.label)).toEqual(['Horas']);
        expect(r.kept.map((c) => c.label)).toEqual(['Estado']);
    });

    it('sin un cambio a la vista (valores que no se muestran) o en la descripción, no afirma que se deshizo', () => {
        expect(netChanges([ch('Secreto', null, null), ch('Secreto', null, null)]).undone).toEqual([]);
        expect(netChanges([ch('Descripción', 'b', 'a', true), ch('Descripción', 'a', 'b', true)]).undone).toEqual([]);
    });
});
