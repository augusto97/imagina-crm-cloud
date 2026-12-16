import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DecideTimesheetInput, TeamTimesheetRow, TimesheetDto, TimesheetSubmissionDto } from '@imagina-base/shared';

import { invalidateForList, markLocalRecordsChange, recordsKeys } from '@/hooks/useRecords';
import { api } from '@/lib/api';

/** v0.1.508 (I11) — Hoja de horas semanal: la mía, la del equipo y la decisión. */
export const timesheetKeys = {
    all: ['timesheet'] as const,
    mine: (week: string | null) => ['timesheet', 'mine', week ?? 'current'] as const,
    team: (week: string | null) => ['timesheet', 'team', week ?? 'current'] as const,
    user: (userId: number, week: string | null) => ['timesheet', 'user', userId, week ?? 'current'] as const,
};

const weekQs = (week: string | null): string => (week ? `?week=${week}` : '');

export function useMyTimesheet(week: string | null) {
    return useQuery({
        queryKey: timesheetKeys.mine(week),
        queryFn: async () => (await api.get<TimesheetDto>(`/me/timesheet${weekQs(week)}`)).data,
    });
}

export function useTeamTimesheets(week: string | null, enabled: boolean) {
    return useQuery({
        queryKey: timesheetKeys.team(week),
        queryFn: async () => (await api.get<{ week_start: string; rows: TeamTimesheetRow[] }>(`/timesheets${weekQs(week)}`)).data,
        enabled,
    });
}

export function useUserTimesheet(userId: number | null, week: string | null) {
    return useQuery({
        queryKey: timesheetKeys.user(userId ?? 0, week),
        queryFn: async () => (await api.get<TimesheetDto>(`/timesheets/users/${userId}${weekQs(week)}`)).data,
        enabled: userId !== null,
    });
}

export function useSubmitTimesheet() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: { week_start: string; note?: string }) => (await api.post<TimesheetDto>('/me/timesheet/submit', input)).data,
        onSuccess: () => void qc.invalidateQueries({ queryKey: timesheetKeys.all }),
    });
}

export function useDecideTimesheet() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async ({ id, ...input }: DecideTimesheetInput & { id: number }) =>
            (await api.post<TimesheetSubmissionDto>(`/timesheets/${id}/decide`, input)).data,
        onSuccess: () => void qc.invalidateQueries({ queryKey: timesheetKeys.all }),
    });
}

/** Sumar tiempo a un registro en un día desde la grilla (una entrada manual). */
export function useAddTimeFromSheet() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async (input: { listId: number; listSlug: string; recordId: number; workDate: string; duration: string }) =>
            api.post(`/lists/${input.listSlug}/records/${input.recordId}/time`, { work_date: input.workDate, duration: input.duration }),
        onSuccess: (_d, input) => {
            void qc.invalidateQueries({ queryKey: timesheetKeys.all });
            markLocalRecordsChange(qc, input.listId);
            invalidateForList(qc, recordsKeys.all, input.listId);
        },
    });
}
