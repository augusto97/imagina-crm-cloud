import { describe, expect, it } from 'vitest';

import type { CommentEntity } from '@/types/comment';

import { commentParamForNotice, resolveCommentParam } from './commentFocus';

const comment = (id: number, user_id: number, created_at: string): CommentEntity => ({ id, user_id, created_at }) as CommentEntity;
const list = [
    comment(1, 7, '2026-12-01T10:00:00.000Z'),
    comment(2, 7, '2026-12-01T10:00:40.000Z'),
    comment(3, 8, '2026-12-01T10:00:41.000Z'),
];

describe('el comentario del que habla un aviso', () => {
    it('por id (push y correo)', () => {
        expect(resolveCommentParam('3', list)?.id).toBe(3);
        expect(resolveCommentParam('99', list)).toBeNull();
    });
    it('por autor y momento (la bandeja): el más cercano de esa persona', () => {
        const param = commentParamForNotice({ actor_id: 7, created_at: '2026-12-01T10:00:41.200Z' });
        expect(resolveCommentParam(param, list)?.id).toBe(2);
    });
    it('una mención en la descripción no tiene comentario: no lleva a ninguno', () => {
        const param = commentParamForNotice({ actor_id: 7, created_at: '2026-12-01T12:00:00.000Z' });
        expect(resolveCommentParam(param, list)).toBeNull();
        expect(resolveCommentParam(null, list)).toBeNull();
        expect(resolveCommentParam('', list)).toBeNull();
    });
});
