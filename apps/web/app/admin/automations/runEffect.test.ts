import { describe, expect, it } from 'vitest';

import type { ActionLogEntry } from '@/types/automation';

import { runDidNothing } from './runEffect';

const e = (action: string, status: ActionLogEntry['status']): ActionLogEntry => ({ action, status, message: '', details: {} }) as ActionLogEntry;

describe('runDidNothing', () => {
    it('todos los pasos se saltaron: no hizo nada', () => {
        expect(runDidNothing({ status: 'success', actions_log: [e('create_record', 'skipped'), e('create_record', 'skipped')] })).toBe(true);
    });

    it('sólo decidió el camino y la rama no tenía nada que hacer', () => {
        expect(runDidNothing({ status: 'success', actions_log: [e('if_else', 'success'), e('send_email', 'skipped')] })).toBe(true);
        expect(runDidNothing({ status: 'success', actions_log: [e('stop_unless', 'success')] })).toBe(true);
    });

    it('una repetición sin vinculados no hizo nada; con vinculados, sí', () => {
        const loop = (total: number): ActionLogEntry => ({ action: 'for_each_linked', status: 'success', message: '', details: { total } }) as ActionLogEntry;
        expect(runDidNothing({ status: 'success', actions_log: [loop(0)] })).toBe(true);
        expect(runDidNothing({ status: 'success', actions_log: [loop(2)] })).toBe(false);
    });

    it('con un solo paso hecho, sí trabajó', () => {
        expect(runDidNothing({ status: 'success', actions_log: [e('create_record', 'success'), e('create_record', 'skipped')] })).toBe(false);
    });

    it('una fallida, en espera o sin registro de pasos conserva su estado', () => {
        expect(runDidNothing({ status: 'failed', actions_log: [e('create_record', 'skipped')] })).toBe(false);
        expect(runDidNothing({ status: 'waiting', actions_log: [e('wait', 'success')] })).toBe(false);
        expect(runDidNothing({ status: 'success', actions_log: [] })).toBe(false);
    });
});
