import { useCallback, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileUp, Loader2, TriangleAlert, Undo2, X } from 'lucide-react';
import {
    BACKGROUND_FROM,
    FILE_IMPORT_CONTENT_TYPE,
    IMPORT_BACKGROUND_MAX_ROWS,
    IMPORT_ID_COLUMN,
    IMPORT_PARENT_COLUMN,
    type ImportCheckResult,
    type ImportCsvPreviewResult,
    type ImportCsvRunResult,
    type ImportOnInvalid,
} from '@imagina-base/shared';

import { JobRunActions, JobRunPanel } from '@/admin/jobs/JobParts';
import { Button } from '@/components/ui/button';
import { useJobRun } from '@/hooks/useBackgroundJobs';
import { bulkHistoryKeys } from '@/hooks/useBulkHistory';
import { fieldsKeys } from '@/hooks/useFields';
import { invalidateForList, recordsKeys } from '@/hooks/useRecords';
import { api, ApiError } from '@/lib/api';
import { getBootData } from '@/lib/boot';
import { appFetch, failureOf } from '@/lib/http';
import { __, _n, sprintf } from '@/lib/i18n';
import { CAP, useCan } from '@/lib/permissions';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { BulkRevertDialog } from './bulk/BulkRevertDialog';
import { exportFileName } from './exportFields';
import { FileDrop } from './import/FileDrop';
import { ImportMapStep } from './import/ImportMapStep';
import { ImportResult } from './import/ImportResult';
import { ImportReviewStep } from './import/ImportReviewStep';
import { enteringRows, importBody, leftOutRows, needsReview, type NewFieldSpec } from './import/importMapping';
import { SheetChooser, XlsxNotesBanner } from './import/SheetChooser';
import { mergeTypeHints, tooLargeMessage, useSpreadsheetFile, type PreparedSpreadsheet } from './import/useSpreadsheetFile';

interface ImportDialogProps {
    listId: number;
    listSlug: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** v0.1.219 — abrir «Actualizar desde un archivo» en su lugar. */
    onUpdateInstead?: () => void;
}

type Step = 'upload' | 'map' | 'review' | 'job' | 'done';

/** El archivo viaja como texto y puede pasar del tope general de un pedido. */
const FILE_BODY = { contentType: FILE_IMPORT_CONTENT_TYPE };

/** El archivo con las filas que quedan afuera, listo para bajar. */
interface ProblemFile {
    blob: Blob;
    name: string;
    rows: number;
}

/**
 * Importa registros a una lista desde un CSV (ClickUp, Airtable, Google
 * Sheets) o una planilla de Excel.
 *
 *  1. Archivo — un .xlsx se abre en el navegador (v0.1.299): se elige la hoja
 *     si hay varias y viaja como texto.
 *  2. Columnas — a qué campo va cada una (o crear uno nuevo).
 *  3. Revisión (v0.1.526) — sólo si hay algo que ver: datos que no se pueden
 *     leer, con su fila y qué hacer con ellas; filas que no entran; opciones
 *     nuevas. Nada se escribe hasta aquí.
 *  4. Importar — pocas filas, en el momento; muchas, en segundo plano: la
 *     ventana se puede cerrar y avisa al terminar. Siempre se puede deshacer.
 */
export function ImportDialog({ listId, listSlug, open, onOpenChange, onUpdateInstead }: ImportDialogProps): JSX.Element {
    const qc = useQueryClient();
    // SEC-30 (v0.1.228): crear campos (y opciones) por el import es tocar el
    // esquema — el API lo rechaza sin `manage_fields`, así que no se ofrece.
    const canCreateFields = useCan(CAP.MANAGE_FIELDS);
    const [step, setStep] = useState<Step>('upload');
    const [file, setFile] = useState<PreparedSpreadsheet | null>(null);
    const [preview, setPreview] = useState<ImportCsvPreviewResult | null>(null);
    const [mapping, setMapping] = useState<Record<number, string>>({});
    // Columnas marcadas como «crear campo nuevo»: índice → {label, type}. Una
    // columna está en uno o en el otro (o en ninguno = no importar).
    const [newFields, setNewFields] = useState<Record<number, NewFieldSpec>>({});
    const [check, setCheck] = useState<ImportCheckResult | null>(null);
    const [onInvalid, setOnInvalid] = useState<ImportOnInvalid>('empty');
    const [problems, setProblems] = useState<ProblemFile | null>(null);
    const [result, setResult] = useState<ImportCsvRunResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<false | 'preview' | 'check' | 'run' | 'download'>(false);
    const [undoId, setUndoId] = useState<number | null>(null);
    const jobRun = useJobRun();

    const message = (err: unknown, fallback: string): string =>
        err instanceof ApiError && err.status === 413 ? tooLargeMessage() : err instanceof Error && err.message !== '' ? err.message : fallback;

    const previewFile = useCallback(
        async (prepared: PreparedSpreadsheet): Promise<void> => {
            setError(null);
            setFile(prepared);
            setBusy('preview');
            try {
                const { data } = await api.post<ImportCsvPreviewResult>(`/lists/${listSlug}/import/preview`, { csv: prepared.csv, source: prepared.source }, FILE_BODY);
                if (!data || !Array.isArray(data.headers)) throw new Error(__('No se pudieron leer las columnas del archivo.'));
                // Los formatos de la planilla (fecha, moneda, %…) mandan sobre lo que adivina el texto.
                const types = mergeTypeHints(data.suggested_types ?? {}, prepared.xlsx);
                const suggested = data.suggested_mapping ?? {};
                setPreview({ ...data, suggested_types: types });
                setMapping(Object.fromEntries(Object.entries(suggested).map(([k, v]) => [Number(k), v])));
                // Lista SIN campos: no hay contra qué mapear, así que cada columna
                // arranca como campo nuevo con el tipo detectado. Las de jerarquía
                // (ID, Subtarea de) no son campos: se mapean solas.
                setNewFields(
                    (data.fields ?? []).length === 0 && canCreateFields
                        ? Object.fromEntries(
                              data.headers.flatMap((header, idx) => {
                                  const s = suggested[String(idx)];
                                  if (s === IMPORT_ID_COLUMN || s === IMPORT_PARENT_COLUMN) return [];
                                  return [[idx, { label: header || sprintf(__('Columna %d'), idx + 1), type: types[String(idx)] ?? 'text' }]];
                              }),
                          )
                        : {},
                );
                setCheck(null);
                setStep('map');
            } catch (err) {
                setError(message(err, __('No se pudo leer el archivo.')));
            } finally {
                setBusy(false);
            }
        },
        [listSlug, canCreateFields],
    );

    const sheet = useSpreadsheetFile(previewFile, IMPORT_BACKGROUND_MAX_ROWS);

    const reset = (): void => {
        setStep('upload');
        setFile(null);
        setPreview(null);
        setMapping({});
        setNewFields({});
        setCheck(null);
        setOnInvalid('empty');
        setProblems(null);
        setResult(null);
        setError(null);
        jobRun.reset();
        sheet.reset();
    };

    const close = (): void => {
        onOpenChange(false);
        // Pequeña espera para que no se vea el reinicio mientras se cierra.
        setTimeout(reset, 200);
    };

    const body = (mode?: ImportOnInvalid) => (file ? importBody(file, { mapping, newFields }, mode) : null);

    /** Las filas que quedan afuera con lo elegido, en un archivo con qué corregir. */
    const problemFile = async (mode: ImportOnInvalid, rows: number): Promise<ProblemFile> => {
        const boot = getBootData();
        const res = await appFetch(`${boot.restRoot.replace(/\/$/, '')}/lists/${listSlug}/import/check/file`, {
            method: 'POST',
            headers: { 'Content-Type': FILE_IMPORT_CONTENT_TYPE, ...(boot.tenantId !== null ? { 'X-Tenant-Id': String(boot.tenantId) } : {}) },
            credentials: 'include',
            body: JSON.stringify(body(mode)),
        });
        if (!res.ok) throw await failureOf(res);
        return { blob: await res.blob(), name: exportFileName(res.headers.get('Content-Disposition') ?? '', `${listSlug}.xlsx`), rows };
    };

    const downloadProblems = async (): Promise<void> => {
        if (!check) return;
        setBusy('download');
        setError(null);
        try {
            saveBlob(await problemFile(onInvalid, leftOutRows(check, onInvalid)));
        } catch (err) {
            setError(message(err, __('No se pudo armar el archivo.')));
        } finally {
            setBusy(false);
        }
    };

    const runImport = async (checked: ImportCheckResult, mode: ImportOnInvalid): Promise<void> => {
        const input = body(mode);
        if (!input || !file) return;
        setBusy('run');
        setError(null);
        try {
            if (checked.total_rows > BACKGROUND_FROM) {
                await jobRun.start({ kind: 'import_create', list: listSlug, file_name: file.fileName.slice(0, 200) || undefined, input });
                setStep('job');
                return;
            }
            // Las que quedan afuera se guardan ANTES de importar: después, las que
            // sí entraron ya existen y se verían como repetidas.
            const left = leftOutRows(checked, mode);
            const kept = left > 0 ? await problemFile(mode, left).catch(() => null) : null;
            const { data } = await api.post<ImportCsvRunResult>(`/lists/${listSlug}/import/run`, input, FILE_BODY);
            setProblems(kept);
            setResult(data);
            setStep('done');
            // Con `invalidateForList` (id ↔ slug): RecordsPage monta los campos por slug.
            invalidateForList(qc, recordsKeys.all, listId);
            invalidateForList(qc, fieldsKeys.all, listId);
            void qc.invalidateQueries({ queryKey: bulkHistoryKeys.forList(listId) });
        } catch (err) {
            setError(message(err, __('No se pudo importar. Vuelve a intentarlo.')));
        } finally {
            setBusy(false);
        }
    };

    const reviewFile = async (): Promise<void> => {
        const input = body();
        if (!input) {
            setError(__('Elige a qué campo va al menos una columna.'));
            return;
        }
        setBusy('check');
        setError(null);
        try {
            const { data } = await api.post<ImportCheckResult>(`/lists/${listSlug}/import/check`, input, FILE_BODY);
            setCheck(data);
            if (needsReview(data)) {
                setStep('review');
                return;
            }
            await runImport(data, 'empty');
        } catch (err) {
            setError(message(err, __('No se pudo revisar el archivo.')));
        } finally {
            setBusy(false);
        }
    };

    const fieldLabel = (slug: string): string => preview?.fields.find((f) => f.slug === slug)?.label ?? slug;
    const entering = check ? enteringRows(check, onInvalid) : 0;
    const jobDone = jobRun.job !== null && !jobRun.active;
    const shownError = error ?? sheet.error;

    return (
        <Dialog.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
            <Dialog.Portal>
                <Dialog.Overlay className="imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40 imcrm-backdrop-blur-sm" />
                <Dialog.Content
                    className={cn(
                        'imcrm-fixed imcrm-left-1/2 imcrm-top-1/2 imcrm-z-50 imcrm-flex imcrm-max-h-[90vh] imcrm-w-[calc(100%-1.5rem)] imcrm-max-w-3xl',
                        'imcrm--translate-x-1/2 imcrm--translate-y-1/2 imcrm-flex-col imcrm-rounded-xl imcrm-border imcrm-border-border imcrm-bg-background imcrm-shadow-imcrm-lg',
                    )}
                    onPointerDownOutside={(e) => step !== 'upload' && e.preventDefault()}
                    data-testid="imcrm-import-dialog"
                >
                    <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-3 imcrm-border-b imcrm-border-border imcrm-px-5 imcrm-py-4">
                        <div className="imcrm-min-w-0">
                            <Dialog.Title className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-base imcrm-font-semibold">
                                <FileUp className="imcrm-h-4 imcrm-w-4 imcrm-text-primary" aria-hidden />
                                {step === 'review' ? __('Revisa antes de importar') : __('Importar desde Excel o CSV')}
                            </Dialog.Title>
                            <Dialog.Description className="imcrm-mt-0.5 imcrm-truncate imcrm-text-xs imcrm-text-muted-foreground">
                                {file && step !== 'upload' ? file.fileName : __('Una planilla de Excel (eliges la hoja) o un CSV de Google Sheets, Airtable o ClickUp.')}
                            </Dialog.Description>
                        </div>
                        <Dialog.Close asChild>
                            <button type="button" aria-label={__('Cerrar')} className="imcrm-tap imcrm-rounded imcrm-p-1 imcrm-text-muted-foreground hover:imcrm-bg-accent">
                                <X className="imcrm-h-4 imcrm-w-4" aria-hidden />
                            </button>
                        </Dialog.Close>
                    </div>

                    <div className="imcrm-min-h-0 imcrm-flex-1 imcrm-overflow-y-auto imcrm-px-5 imcrm-py-4">
                        {shownError && (
                            <p role="alert" className="imcrm-mb-3 imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-px-3 imcrm-py-2 imcrm-text-sm imcrm-text-destructive">
                                {shownError}
                            </p>
                        )}

                        {step === 'upload' && sheet.pending !== null && (
                            <SheetChooser book={sheet.pending} busy={busy !== false || sheet.reading} onChoose={(i) => void sheet.chooseSheet(i)} onCancel={() => sheet.reset()} />
                        )}
                        {step === 'upload' && sheet.pending === null && (
                            <>
                                <FileDrop
                                    busy={busy !== false || sheet.reading}
                                    title={__('Elige un archivo o suéltalo aquí')}
                                    hint={sprintf(__('Excel (.xlsx, hasta 15 MB) o CSV, con los nombres de las columnas en la primera fila. Hasta %s filas.'), formatNumber(IMPORT_BACKGROUND_MAX_ROWS))}
                                    onFile={(f) => {
                                        setError(null);
                                        void sheet.openFile(f);
                                    }}
                                    testId="imcrm-import-file"
                                />
                                {onUpdateInstead && (
                                    <p className="imcrm-mt-3 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground">
                                        {__('¿El archivo es para cambiar registros que ya existen (precios, existencias…)?')}{' '}
                                        <button
                                            type="button"
                                            className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline"
                                            onClick={() => {
                                                close();
                                                onUpdateInstead();
                                            }}
                                            data-testid="imcrm-import-update-instead"
                                        >
                                            {__('Actualizar desde un archivo')}
                                        </button>
                                    </p>
                                )}
                            </>
                        )}

                        {step === 'map' && preview !== null && (
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                                {file?.xlsx && <XlsxNotesBanner notes={file.xlsx} />}
                                <ImportMapStep
                                    preview={preview}
                                    mapping={mapping}
                                    newFields={newFields}
                                    onMappingChange={setMapping}
                                    onNewFieldsChange={setNewFields}
                                    canCreateFields={canCreateFields}
                                />
                            </div>
                        )}

                        {step === 'review' && check !== null && (
                            <ImportReviewStep check={check} onInvalid={onInvalid} onChange={setOnInvalid} onDownload={() => void downloadProblems()} downloading={busy === 'download'} />
                        )}

                        {step === 'job' && (
                            <JobRunPanel run={jobRun}>
                                {jobRun.job?.result && <ImportResult result={jobRun.job.result as unknown as ImportCsvRunResult} fieldLabel={fieldLabel} showErrors={false} />}
                            </JobRunPanel>
                        )}

                        {step === 'done' && result !== null && (
                            <div className="imcrm-space-y-3" aria-live="polite">
                                <p className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm imcrm-font-medium" data-testid="imcrm-import-summary">
                                    {result.imported > 0 ? (
                                        <CheckCircle2 className="imcrm-h-5 imcrm-w-5 imcrm-shrink-0 imcrm-text-success" aria-hidden />
                                    ) : (
                                        <TriangleAlert className="imcrm-h-5 imcrm-w-5 imcrm-shrink-0 imcrm-text-warning" aria-hidden />
                                    )}
                                    {result.imported > 0
                                        ? sprintf(_n('Se importó %s registro.', 'Se importaron %s registros.', result.imported), formatNumber(result.imported))
                                        : __('No se importó ningún registro.')}
                                </p>
                                <ImportResult result={result} fieldLabel={fieldLabel} showErrors />
                            </div>
                        )}
                    </div>

                    {step !== 'upload' && (
                        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-end imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-px-5 imcrm-py-3">
                            {step === 'map' && (
                                <>
                                    <Button
                                        variant="ghost"
                                        onClick={() => {
                                            sheet.reset();
                                            setStep('upload');
                                        }}
                                        disabled={busy !== false}
                                    >
                                        {__('Otro archivo')}
                                    </Button>
                                    <Button onClick={() => void reviewFile()} disabled={busy !== false} className="imcrm-gap-2" data-testid="imcrm-import-continue">
                                        {busy !== false && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}
                                        {busy === 'check' ? __('Revisando el archivo…') : busy === 'run' ? __('Importando…') : __('Importar')}
                                    </Button>
                                </>
                            )}
                            {step === 'review' && check !== null && (
                                <>
                                    <Button variant="ghost" onClick={() => setStep('map')} disabled={busy !== false}>
                                        {__('Volver a las columnas')}
                                    </Button>
                                    <Button
                                        onClick={() => void runImport(check, onInvalid)}
                                        disabled={busy !== false || entering === 0 || check.plan_error !== null}
                                        className="imcrm-gap-2"
                                        data-testid="imcrm-import-run"
                                    >
                                        {busy === 'run' && <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" aria-hidden />}
                                        {busy === 'run'
                                            ? __('Importando…')
                                            : entering === 0
                                              ? __('No hay filas para importar')
                                              : sprintf(_n('Importar %s registro', 'Importar %s registros', entering), formatNumber(entering))}
                                    </Button>
                                </>
                            )}
                            {step === 'job' && <JobRunActions run={jobRun} onClose={close} onUndo={(job) => setUndoId(job.edit_id)} />}
                            {step === 'done' && result !== null && (
                                <>
                                    {result.imported === 0 && (
                                        <Button variant="ghost" onClick={() => setStep('map')}>
                                            {__('Volver a las columnas')}
                                        </Button>
                                    )}
                                    {problems && (
                                        <Button variant="outline" onClick={() => saveBlob(problems)} className="imcrm-gap-1.5" data-testid="imcrm-import-problems-file">
                                            <Download className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            {sprintf(_n('Descargar la fila por corregir', 'Descargar las %s filas por corregir', problems.rows), formatNumber(problems.rows))}
                                        </Button>
                                    )}
                                    {result.edit_id && (
                                        <Button variant="outline" onClick={() => setUndoId(result.edit_id!)} className="imcrm-gap-1.5" data-testid="imcrm-import-undo">
                                            <Undo2 className="imcrm-h-4 imcrm-w-4" aria-hidden />
                                            {__('Deshacer esta importación')}
                                        </Button>
                                    )}
                                    <Button onClick={close} data-testid="imcrm-import-close">
                                        {__('Listo')}
                                    </Button>
                                </>
                            )}
                        </div>
                    )}
                </Dialog.Content>
            </Dialog.Portal>
            {undoId !== null && (step === 'done' || jobDone) && (
                <BulkRevertDialog
                    open
                    kind="import"
                    onOpenChange={(o) => {
                        if (!o) {
                            setUndoId(null);
                            close();
                        }
                    }}
                    listId={listId}
                    editId={undoId}
                    summary={sprintf(__('Lo que entró desde «%s»'), file?.fileName ?? '')}
                />
            )}
        </Dialog.Root>
    );
}

function saveBlob(f: ProblemFile): void {
    const url = URL.createObjectURL(f.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
