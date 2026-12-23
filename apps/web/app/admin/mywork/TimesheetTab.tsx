import { useState } from 'react';
import { Link } from 'react-router';
import { Check, ChevronLeft, ChevronRight, Clock, Loader2, Plus, Send, X } from 'lucide-react';
import { addDaysYmd, formatHours, TIMESHEET_STATUS_LABELS, type TimesheetDto, type TimesheetRow, type TimesheetSubmissionDto } from '@imagina-base/shared';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/components/ui/toast';
import { useAddTimeFromSheet, useDecideTimesheet, useMyTimesheet, useSubmitTimesheet, useTeamTimesheets, useUserTimesheet } from '@/hooks/useTimesheet';
import { __, sprintf } from '@/lib/i18n';
import { useCan } from '@/lib/permissions';
import { loadFailed } from '@/lib/queryState';
import { cn } from '@/lib/utils';

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const dayLabel = (ymd: string, i: number): string => `${__(DAY_NAMES[i] ?? '')} ${Number(ymd.slice(8, 10))}`;
const rangeLabel = (start: string): string => {
    const end = addDaysYmd(start, 6);
    return `${Number(start.slice(8, 10))}/${Number(start.slice(5, 7))} – ${Number(end.slice(8, 10))}/${Number(end.slice(5, 7))}/${end.slice(0, 4)}`;
};
const errorText = (err: unknown): string | undefined => (err instanceof Error ? err.message : undefined);

/**
 * v0.1.508 (I11) — «Horas» en Mi trabajo: la semana de lunes a domingo con los
 * registros en filas (del registro de tiempo de siempre), sumar tiempo desde
 * la grilla y enviarla a aprobar. Un admin o un manager ve además las hojas
 * del equipo y las aprueba o rechaza.
 */
export function TimesheetTab(): JSX.Element {
    const [week, setWeek] = useState<string | null>(null);
    const mine = useMyTimesheet(week);
    const approver = useCan('workspace_admin');
    const current = mine.data?.week_start ?? null;
    const move = (days: number): void => {
        if (current) setWeek(addDaysYmd(current, days));
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-4" data-testid="timesheet-tab" data-tour="mywork-hours">
            <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                <Button type="button" size="icon" variant="outline" onClick={() => move(-7)} aria-label={__('Semana anterior')} data-testid="timesheet-prev">
                    <ChevronLeft className="imcrm-h-4 imcrm-w-4" />
                </Button>
                <span className="imcrm-min-w-[11rem] imcrm-text-center imcrm-text-sm imcrm-font-medium imcrm-tabular-nums" data-testid="timesheet-range">
                    {current ? rangeLabel(current) : '…'}
                </span>
                <Button type="button" size="icon" variant="outline" onClick={() => move(7)} aria-label={__('Semana siguiente')} data-testid="timesheet-next">
                    <ChevronRight className="imcrm-h-4 imcrm-w-4" />
                </Button>
                {week !== null && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setWeek(null)}>
                        {__('Esta semana')}
                    </Button>
                )}
            </div>

            {mine.isLoading ? (
                <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-text-muted-foreground">
                    <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />
                    {__('Cargando…')}
                </p>
            ) : loadFailed(mine) || !mine.data ? (
                <p className="imcrm-text-sm imcrm-text-destructive">{__('No se pudieron cargar tus horas.')}</p>
            ) : (
                <>
                    <TimesheetGrid sheet={mine.data} editable={mine.data.submission?.status !== 'approved'} />
                    <SubmitBar sheet={mine.data} />
                </>
            )}

            {approver && current && <TeamTimesheets week={current} />}
        </div>
    );
}

/** La grilla registros × días. `editable`: cada celda suma tiempo. */
export function TimesheetGrid({ sheet, editable }: { sheet: TimesheetDto; editable: boolean }): JSX.Element {
    if (sheet.rows.length === 0) {
        return (
            <Card className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-1 imcrm-p-6 imcrm-text-center" data-testid="timesheet-empty">
                <Clock className="imcrm-h-6 imcrm-w-6 imcrm-text-muted-foreground" aria-hidden />
                <p className="imcrm-text-sm imcrm-font-medium">{__('Esta semana no hay tiempo registrado')}</p>
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Usa el cronómetro o «Registrar tiempo» en la ficha de un registro; aquí se suma solo.')}
                </p>
            </Card>
        );
    }
    return (
        <Card className="imcrm-overflow-x-auto">
            <table className="imcrm-w-full imcrm-min-w-[640px] imcrm-text-sm" data-testid="timesheet-grid">
                <thead>
                    <tr className="imcrm-border-b imcrm-border-border imcrm-text-xs imcrm-text-muted-foreground">
                        <th className="imcrm-px-3 imcrm-py-2 imcrm-text-left imcrm-font-medium">{__('Registro')}</th>
                        {sheet.days.map((d, i) => (
                            <th key={d} className="imcrm-w-[4.5rem] imcrm-px-1 imcrm-py-2 imcrm-text-center imcrm-font-medium">
                                {dayLabel(d, i)}
                            </th>
                        ))}
                        <th className="imcrm-w-[6.5rem] imcrm-whitespace-nowrap imcrm-px-3 imcrm-py-2 imcrm-text-right imcrm-font-medium">{__('Total')}</th>
                    </tr>
                </thead>
                <tbody className="imcrm-divide-y imcrm-divide-border">
                    {sheet.rows.map((row) => (
                        <tr key={row.record_id} data-timesheet-row={row.record_id}>
                            <td className="imcrm-max-w-[16rem] imcrm-px-3 imcrm-py-1.5">
                                <Link to={`/lists/${row.list_slug}/records/${row.record_id}`} className="imcrm-block imcrm-truncate imcrm-font-medium hover:imcrm-underline">
                                    {row.record_title}
                                </Link>
                                <span className="imcrm-block imcrm-truncate imcrm-text-[11px] imcrm-text-muted-foreground">{row.list_name}</span>
                            </td>
                            {row.seconds.map((secs, i) => (
                                <td key={i} className="imcrm-whitespace-nowrap imcrm-px-1 imcrm-py-1 imcrm-text-center imcrm-tabular-nums">
                                    {editable ? <AddTimeCell row={row} day={sheet.days[i]!} seconds={secs} /> : <span className={cn('imcrm-text-xs', secs === 0 && 'imcrm-text-muted-foreground/50')}>{formatHours(secs)}</span>}
                                </td>
                            ))}
                            <td className="imcrm-whitespace-nowrap imcrm-px-3 imcrm-py-1.5 imcrm-text-right imcrm-font-medium imcrm-tabular-nums">{formatHours(row.total)}</td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr className="imcrm-border-t imcrm-border-border imcrm-bg-muted/40 imcrm-text-xs imcrm-font-semibold">
                        <td className="imcrm-px-3 imcrm-py-2">{__('Total del día')}</td>
                        {sheet.day_totals.map((s, i) => (
                            <td key={i} className="imcrm-px-1 imcrm-py-2 imcrm-text-center imcrm-tabular-nums">
                                {formatHours(s)}
                            </td>
                        ))}
                        <td className="imcrm-px-3 imcrm-py-2 imcrm-text-right imcrm-tabular-nums" data-testid="timesheet-total">
                            {formatHours(sheet.total)}
                        </td>
                    </tr>
                </tfoot>
            </table>
            {sheet.running && (
                <p className="imcrm-border-t imcrm-border-border imcrm-px-3 imcrm-py-2 imcrm-text-[11px] imcrm-text-muted-foreground">
                    {__('Hay un cronómetro en curso: su tiempo se suma cuando lo detengas.')}
                </p>
            )}
        </Card>
    );
}

function AddTimeCell({ row, day, seconds }: { row: TimesheetRow; day: string; seconds: number }): JSX.Element {
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState('');
    const add = useAddTimeFromSheet();
    const toast = useToast();
    const save = (): void => {
        if (value.trim() === '') return;
        add.mutate(
            { listId: row.list_id, listSlug: row.list_slug, recordId: row.record_id, workDate: day, duration: value.trim() },
            {
                onSuccess: () => {
                    setOpen(false);
                    setValue('');
                },
                onError: (err) => toast.error(__('No se pudo sumar el tiempo'), errorText(err)),
            },
        );
    };
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className={cn(
                        'imcrm-group imcrm-inline-flex imcrm-h-7 imcrm-w-full imcrm-items-center imcrm-justify-center imcrm-rounded imcrm-text-xs hover:imcrm-bg-muted',
                        seconds === 0 && 'imcrm-text-muted-foreground/50',
                    )}
                    aria-label={sprintf(__('Sumar tiempo a «%1$s» el %2$s'), row.record_title, day)}
                    data-testid={`timesheet-cell-${row.record_id}-${day}`}
                >
                    {seconds === 0 ? <Plus className="imcrm-h-3 imcrm-w-3 imcrm-opacity-0 group-hover:imcrm-opacity-100" aria-hidden /> : formatHours(seconds)}
                </button>
            </PopoverTrigger>
            <PopoverContent align="center" className="imcrm-w-56 imcrm-p-2">
                <form
                    className="imcrm-flex imcrm-flex-col imcrm-gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        save();
                    }}
                >
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">{__('Sumar tiempo (por ejemplo «1h 30m» o «45m»)')}</p>
                    <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="1h 30m" className="imcrm-h-8" data-testid="timesheet-cell-input" />
                    <Button type="submit" size="sm" disabled={add.isPending || value.trim() === ''} data-testid="timesheet-cell-save">
                        {__('Sumar')}
                    </Button>
                </form>
            </PopoverContent>
        </Popover>
    );
}

function StatusChip({ submission }: { submission: TimesheetSubmissionDto | null }): JSX.Element | null {
    if (!submission) return null;
    const tone =
        submission.status === 'approved'
            ? 'imcrm-bg-success/10 imcrm-text-success'
            : submission.status === 'rejected'
              ? 'imcrm-bg-destructive/10 imcrm-text-destructive'
              : 'imcrm-bg-amber-500/10 imcrm-text-amber-700 dark:imcrm-text-amber-300';
    return (
        <span className={cn('imcrm-inline-flex imcrm-items-center imcrm-rounded-full imcrm-px-2 imcrm-py-0.5 imcrm-text-xs imcrm-font-medium', tone)} data-testid="timesheet-status">
            {__(TIMESHEET_STATUS_LABELS[submission.status])}
        </span>
    );
}

function SubmitBar({ sheet }: { sheet: TimesheetDto }): JSX.Element {
    const submit = useSubmitTimesheet();
    const toast = useToast();
    const [note, setNote] = useState('');
    const sub = sheet.submission;
    const canSend = sheet.total > 0 && sub?.status !== 'approved' && sub?.status !== 'submitted';
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-3 sm:imcrm-flex-row sm:imcrm-items-center" data-testid="timesheet-submit-bar">
            <div className="imcrm-flex imcrm-min-w-0 imcrm-flex-1 imcrm-flex-col imcrm-gap-1 imcrm-text-sm">
                <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                    <span className="imcrm-font-medium">{sprintf(__('Total de la semana: %s'), formatHours(sheet.total))}</span>
                    <StatusChip submission={sub} />
                </div>
                {sub?.status === 'approved' && (
                    <span className="imcrm-text-xs imcrm-text-muted-foreground">
                        {sprintf(__('Aprobada por %s. La semana queda cerrada.'), sub.decided_by_name ?? '—')}
                    </span>
                )}
                {sub?.status === 'rejected' && (
                    <span className="imcrm-text-xs imcrm-text-destructive">
                        {sub.decision_note ? sprintf(__('Rechazada: %s'), sub.decision_note) : __('Rechazada. Revísala y vuelve a enviarla.')}
                    </span>
                )}
                {sub?.status === 'submitted' && <span className="imcrm-text-xs imcrm-text-muted-foreground">{__('Esperando que un admin o un manager la apruebe.')}</span>}
            </div>
            {canSend && (
                <div className="imcrm-flex imcrm-items-center imcrm-gap-2">
                    <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={__('Nota (opcional)')} className="imcrm-h-9 sm:imcrm-w-56" />
                    <Button
                        type="button"
                        disabled={submit.isPending}
                        onClick={() =>
                            submit.mutate(
                                { week_start: sheet.week_start, ...(note.trim() ? { note: note.trim() } : {}) },
                                { onSuccess: () => toast.success(__('Enviaste la semana a aprobar')), onError: (err) => toast.error(__('No se pudo enviar'), errorText(err)) },
                            )
                        }
                        data-testid="timesheet-submit"
                    >
                        <Send className="imcrm-h-4 imcrm-w-4" aria-hidden />
                        {sub?.status === 'rejected' ? __('Volver a enviar') : __('Enviar a aprobar')}
                    </Button>
                </div>
            )}
        </div>
    );
}

/** Las hojas del equipo de la semana (sólo admin y manager). */
function TeamTimesheets({ week }: { week: string }): JSX.Element | null {
    const team = useTeamTimesheets(week, true);
    const decide = useDecideTimesheet();
    const toast = useToast();
    const [viewing, setViewing] = useState<number | null>(null);
    const [rejecting, setRejecting] = useState<number | null>(null);
    const [reason, setReason] = useState('');
    const person = useUserTimesheet(viewing, week);
    if (!team.data) return null;
    const rows = team.data.rows.filter((r) => r.total > 0 || r.submission !== null);
    const act = (id: number, decision: 'approve' | 'reject', note?: string): void =>
        decide.mutate(
            { id, decision, ...(note ? { note } : {}) },
            {
                onSuccess: () => {
                    setRejecting(null);
                    setReason('');
                    toast.success(decision === 'approve' ? __('Semana aprobada') : __('Semana rechazada'));
                },
                onError: (err) => toast.error(__('No se pudo guardar la decisión'), errorText(err)),
            },
        );
    return (
        <section data-testid="timesheet-team">
            <h2 className="imcrm-mb-1.5 imcrm-text-xs imcrm-font-semibold imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground">{__('Horas del equipo')}</h2>
            {rows.length === 0 ? (
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{__('Nadie del equipo registró tiempo esta semana.')}</p>
            ) : (
                <Card>
                    <ul className="imcrm-divide-y imcrm-divide-border">
                        {rows.map((r) => {
                            const sub = r.submission;
                            const pending = sub?.status === 'submitted';
                            return (
                                <li key={r.user_id} className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-px-3 imcrm-py-2.5" data-timesheet-person={r.user_id}>
                                    <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-gap-2">
                                        <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-sm imcrm-font-medium">{r.user_name}</span>
                                        <span className="imcrm-text-sm imcrm-tabular-nums">{formatHours(r.total)}</span>
                                        <StatusChip submission={sub} />
                                        <Button type="button" size="sm" variant="ghost" onClick={() => setViewing(viewing === r.user_id ? null : r.user_id)}>
                                            {viewing === r.user_id ? __('Ocultar') : __('Ver')}
                                        </Button>
                                        {pending && sub && (
                                            <>
                                                <Button type="button" size="sm" disabled={decide.isPending} onClick={() => act(sub.id, 'approve')} data-testid="timesheet-approve">
                                                    <Check className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                                    {__('Aprobar')}
                                                </Button>
                                                <Button type="button" size="sm" variant="outline" onClick={() => setRejecting(rejecting === sub.id ? null : sub.id)} data-testid="timesheet-reject">
                                                    <X className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />
                                                    {__('Rechazar')}
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                    {pending && sub && sub.note && <p className="imcrm-text-xs imcrm-text-muted-foreground">{sprintf(__('Nota: %s'), sub.note)}</p>}
                                    {rejecting === sub?.id && sub && (
                                        <form
                                            className="imcrm-flex imcrm-items-center imcrm-gap-2"
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                act(sub.id, 'reject', reason.trim() || undefined);
                                            }}
                                        >
                                            <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={__('Motivo (opcional)')} className="imcrm-h-8" />
                                            <Button type="submit" size="sm" variant="destructive" disabled={decide.isPending} data-testid="timesheet-reject-confirm">
                                                {__('Rechazar')}
                                            </Button>
                                        </form>
                                    )}
                                    {viewing === r.user_id && (person.data ? <TimesheetGrid sheet={person.data} editable={false} /> : <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" />)}
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            )}
        </section>
    );
}
