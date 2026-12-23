// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { setBootTenant } from '@/lib/boot';

import { commentDraftKey, hasCommentDraft, useCommentDraft } from './useCommentDraft';

describe('useCommentDraft (v0.1.525)', () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        setBootTenant(1);
    });

    it('lo escrito vuelve al reabrir la ficha, en su registro', () => {
        const first = renderHook(() => useCommentDraft(7, 100, 'new'));
        expect(first.result.current).toMatchObject({ text: '', restored: false });
        act(() => first.result.current.setText('Llamar el lunes'));
        first.unmount();

        expect(renderHook(() => useCommentDraft(7, 100, 'new')).result.current).toMatchObject({ text: 'Llamar el lunes', restored: true });
        expect(renderHook(() => useCommentDraft(7, 101, 'new')).result.current.text).toBe('');
        expect(renderHook(() => useCommentDraft(8, 100, 'new')).result.current.text).toBe('');
    });

    it('un borrador interno vuelve interno; el marcado para el cliente, para el cliente', () => {
        const a = renderHook(() => useCommentDraft(7, 100, 'new'));
        act(() => a.result.current.setText('Sólo para el equipo'));
        a.unmount();
        const b = renderHook(() => useCommentDraft(7, 100, 'new'));
        expect(b.result.current.audience).toBe('internal');
        act(() => b.result.current.setAudience('client'));
        b.unmount();
        expect(renderHook(() => useCommentDraft(7, 100, 'new')).result.current).toMatchObject({ text: 'Sólo para el equipo', audience: 'client' });
    });

    it('otra empresa no ve el borrador', () => {
        const a = renderHook(() => useCommentDraft(7, 100, 'new'));
        act(() => a.result.current.setText('de la empresa 1'));
        a.unmount();
        setBootTenant(2);
        expect(renderHook(() => useCommentDraft(7, 100, 'new')).result.current.text).toBe('');
    });

    it('la respuesta a cada hilo tiene el suyo, y al enviarla se borra', () => {
        const a = renderHook(() => useCommentDraft(7, 100, 'reply-1'));
        act(() => a.result.current.setText('Listo'));
        expect(hasCommentDraft(7, 100, 'reply-1')).toBe(true);
        expect(hasCommentDraft(7, 100, 'reply-2')).toBe(false);
        act(() => a.result.current.clear());
        expect(a.result.current.text).toBe('');
        expect(hasCommentDraft(7, 100, 'reply-1')).toBe(false);
    });

    it('si se envía y mientras tanto se pasa a otro registro, no borra el borrador del otro', () => {
        const { result, rerender } = renderHook(({ id }) => useCommentDraft(7, id, 'new'), { initialProps: { id: 100 } });
        act(() => result.current.setText('para el 100'));
        const clear100 = result.current.clear;
        rerender({ id: 101 });
        expect(result.current.text).toBe('');
        act(() => result.current.setText('para el 101'));
        act(() => clear100());
        expect(result.current.text).toBe('para el 101');
        expect(hasCommentDraft(7, 100, 'new')).toBe(false);
        expect(hasCommentDraft(7, 101, 'new')).toBe(true);
    });

    it('sólo espacios, o el texto como estaba, no es un borrador', () => {
        const a = renderHook(() => useCommentDraft(7, 100, 'edit-9', 'Como estaba'));
        expect(a.result.current.text).toBe('Como estaba');
        act(() => a.result.current.setText('Como estaba, y más'));
        expect(hasCommentDraft(7, 100, 'edit-9')).toBe(true);
        act(() => a.result.current.setText('Como estaba'));
        expect(hasCommentDraft(7, 100, 'edit-9')).toBe(false);
        act(() => a.result.current.setText('   '));
        expect(hasCommentDraft(7, 100, 'edit-9')).toBe(false);
    });

    it('un valor dañado en el navegador no rompe nada', () => {
        window.sessionStorage.setItem(commentDraftKey(7, 100, 'new'), '{no es json');
        expect(renderHook(() => useCommentDraft(7, 100, 'new')).result.current.text).toBe('');
    });
});
