import { describe, expect, it, vi } from 'vitest';

import type { RecordEntity, RecordListResponse } from '@/types/record';

import { joinPages } from './useRecords';

const page = (ids: number[], total: number): RecordListResponse =>
    ({ data: ids.map((id) => ({ id }) as RecordEntity), meta: { total } }) as RecordListResponse;
const ok = (data: RecordListResponse) => ({ data, isLoading: false, isFetching: false, isError: false, refetch: vi.fn() });
const loading = { isLoading: true, isFetching: true, isError: false, refetch: vi.fn() };
const ids = (rows: RecordEntity[]): number[] => rows.map((r) => r.id);

describe('páginas unidas («Ver más»)', () => {
    it('una detrás de otra, sin repetir el que se corrió de página', () => {
        const out = joinPages([ok(page([1, 2, 3], 6)), ok(page([3, 4, 5], 7))]);
        expect(ids(out.rows)).toEqual([1, 2, 3, 4, 5]);
        expect(out).toMatchObject({ total: 7, loading: false, failed: null });
    });

    it('mientras llega la siguiente se ve lo que ya está', () => {
        const out = joinPages([ok(page([1, 2], 4)), loading]);
        expect(ids(out.rows)).toEqual([1, 2]);
        expect(out.loading).toBe(true);
    });

    it('una página que falta corta ahí: nunca un hueco en el medio', () => {
        const failed = { isLoading: false, isFetching: false, isError: true, error: new Error('x'), refetch: vi.fn() };
        const out = joinPages([ok(page([1, 2], 6)), failed, ok(page([5, 6], 6))]);
        expect(ids(out.rows)).toEqual([1, 2]);
        expect(out.failed?.refetch).toBe(failed.refetch);
    });

    it('sin páginas, nada', () => {
        expect(joinPages([])).toEqual({ rows: [], total: 0, loading: false, failed: null });
    });
});
