import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Sparkles, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useFields } from '@/hooks/useFields';
import { useList } from '@/hooks/useLists';
import { assistantPanel } from '@/admin/assistant/assistantPanelStore';
import { useCreateSavedView } from '@/hooks/useSavedViews';
import { ApiError } from '@/lib/api';
import { __, _n, sprintf } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { SavedViewConfig, SavedViewEntity, SavedViewType } from '@/types/view';

import { CardsConfigPanel } from './CardsConfigPanel';

interface SaveViewDialogProps {
    listId: number;
    config: SavedViewConfig;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCreated?: (view: SavedViewEntity) => void;
}

/**
 * Dialog que captura el `config` actual (filters/sort/search) y lo
 * persiste como una nueva vista guardada. Es la UX detrás del botón "+"
 * en `ViewsTabs`.
 */
export function SaveViewDialog({
    listId,
    config,
    open,
    onOpenChange,
    onCreated,
}: SaveViewDialogProps): JSX.Element {
    const [describe, setDescribe] = useState('');
    const listForName = useList(listId);
    const askAssistant = (): void => {
        const text = describe.trim();
        if (text === '') return;
        const name = listForName.data?.name ?? '';
        assistantPanel.ask(
            name
                ? sprintf(__('En la lista «%1$s», crea una vista: %2$s'), name, text)
                : sprintf(__('Crea una vista en esta lista: %s'), text),
        );
        setDescribe('');
        onOpenChange(false);
    };
    const create = useCreateSavedView(listId);
    const fields = useFields(listId);
    const [name, setName] = useState('');
    const [setDefault, setSetDefault] = useState(false);
    // v0.1.139 — `spreadsheet` no es un tipo del backend: es una vista
    // `table` con la presentación de hoja de cálculo. Se ofrece como una
    // opción más porque para el usuario ES otro tipo de vista (en ClickUp
    // "Tabla" y "Lista" son entradas distintas del menú de vistas).
    const [type, setType] = useState<SavedViewType | 'spreadsheet'>('table');
    const [groupByFieldId, setGroupByFieldId] = useState<number>(0);
    const [dateFieldId, setDateFieldId] = useState<number>(0);
    // B1 — Gantt: fecha de inicio (obligatoria) y de fin (opcional: sin fin, hitos).
    const [ganttStartId, setGanttStartId] = useState<number>(0);
    const [ganttEndId, setGanttEndId] = useState<number>(0);
    // B2 — Carga de trabajo: la persona asignada y las fechas (inicio y fin, o una sola).
    const [workloadPersonId, setWorkloadPersonId] = useState<number>(0);
    const [workloadStartId, setWorkloadStartId] = useState<number>(0);
    const [workloadEndId, setWorkloadEndId] = useState<number>(0);
    const [cardFieldIds, setCardFieldIds] = useState<number[]>([]);
    const [cardCoverFieldId, setCardCoverFieldId] = useState<number>(0);
    const [cardSize, setCardSize] = useState<'compact' | 'comfortable' | 'spacious'>('comfortable');
    const [error, setError] = useState<string | null>(null);

    // v0.1.297 — el kanban también se arma por una persona («por vendedor»); los
    // de selección primero.
    const selectFields = useMemo(
        () => [
            ...(fields.data ?? []).filter((f) => f.type === 'select'),
            ...(fields.data ?? []).filter((f) => f.type === 'user'),
            // C1 — y por equipo.
            ...(fields.data ?? []).filter((f) => f.type === 'team'),
        ],
        [fields.data],
    );
    const dateFields = useMemo(
        () => (fields.data ?? []).filter((f) => f.type === 'date' || f.type === 'datetime'),
        [fields.data],
    );
    const personFields = useMemo(() => (fields.data ?? []).filter((f) => f.type === 'user'), [fields.data]);

    useEffect(() => {
        if (!open) {
            setName('');
            setSetDefault(false);
            setType('table');
            setGroupByFieldId(0);
            setDateFieldId(0);
            setGanttStartId(0);
            setGanttEndId(0);
            setWorkloadPersonId(0);
            setWorkloadStartId(0);
            setWorkloadEndId(0);
            setCardFieldIds([]);
            setCardCoverFieldId(0);
            setCardSize('comfortable');
            setError(null);
            create.reset();
        }
        // Sólo al cambiar `open`. `create` (objeto de mutación de react-query) es
        // una referencia NUEVA en cada render; incluirlo aquí disparaba el effect
        // en cada render → `create.reset()` → re-render → loop infinito ("Maximum
        // update depth"). El `reset()` sólo debe correr al cerrar el diálogo.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // Auto-selección al cambiar de tipo: menos clics para el operador.
    useEffect(() => {
        if (type === 'kanban' && groupByFieldId === 0 && selectFields.length > 0) {
            setGroupByFieldId(selectFields[0]!.id);
        }
        if (type === 'calendar' && dateFieldId === 0 && dateFields.length > 0) {
            setDateFieldId(dateFields[0]!.id);
        }
        if (type === 'gantt' && ganttStartId === 0 && dateFields.length > 0) {
            setGanttStartId(dateFields[0]!.id);
            if (dateFields.length > 1) setGanttEndId(dateFields[1]!.id);
        }
        if (type === 'workload' && workloadPersonId === 0 && personFields.length > 0) {
            setWorkloadPersonId(personFields[0]!.id);
            if (dateFields.length > 0) setWorkloadStartId(dateFields[0]!.id);
            if (dateFields.length > 1) setWorkloadEndId(dateFields[1]!.id);
        }
    }, [type, groupByFieldId, dateFieldId, ganttStartId, workloadPersonId, selectFields, dateFields, personFields]);

    const handleSubmit = async (e: React.FormEvent): Promise<void> => {
        e.preventDefault();
        setError(null);

        // Para vistas alternativas empacamos el config específico y
        // omitimos filters/sort que pertenecen al state de table.
        const payloadConfig: SavedViewConfig =
            type === 'kanban'
                ? { group_by_field_id: groupByFieldId }
                : type === 'calendar'
                  ? { date_field_id: dateFieldId }
                  : type === 'gantt'
                    ? {
                        gantt_start_field_id: ganttStartId,
                        ...(ganttEndId > 0 && ganttEndId !== ganttStartId ? { gantt_end_field_id: ganttEndId } : {}),
                    }
                  : type === 'workload'
                    ? {
                        workload_person_field_id: workloadPersonId,
                        ...(workloadStartId > 0 ? { workload_start_field_id: workloadStartId } : {}),
                        ...(workloadEndId > 0 && workloadEndId !== workloadStartId ? { workload_end_field_id: workloadEndId } : {}),
                    }
                  : type === 'cards'
                    ? {
                        card_field_ids: cardFieldIds,
                        ...(cardCoverFieldId > 0 ? { card_cover_field_id: cardCoverFieldId } : {}),
                        card_size: cardSize,
                    }
                    : type === 'spreadsheet'
                      // Hoja de cálculo: plana por definición (no agrupa) y
                      // con la presentación de grilla.
                      ? { ...config, spreadsheet: true, group_by_field_id: undefined }
                      : config;

        try {
            const view = await create.mutateAsync({
                name: name.trim(),
                type: type === 'spreadsheet' ? 'table' : type,
                config: payloadConfig,
                is_default: setDefault,
            });
            onCreated?.(view);
            onOpenChange(false);
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : 'Error');
        }
    };

    const summary = describeConfig(config);

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay
                    className={cn(
                        'imcrm-fixed imcrm-inset-0 imcrm-z-50 imcrm-bg-black/40 imcrm-backdrop-blur-sm',
                    )}
                />
                <Dialog.Content
                    className={cn(
                        'imcrm-fixed imcrm-left-1/2 imcrm-top-1/2 imcrm-z-50 imcrm-w-[calc(100%-1.5rem)] imcrm-max-w-md',
                        'imcrm--translate-x-1/2 imcrm--translate-y-1/2',
                        'imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-p-6 imcrm-shadow-imcrm-lg',
                    )}
                >
                    <div className="imcrm-flex imcrm-items-start imcrm-justify-between imcrm-gap-2">
                        <div>
                            <Dialog.Title className="imcrm-text-base imcrm-font-semibold">
                                {__('Guardar como vista')}
                            </Dialog.Title>
                            <Dialog.Description className="imcrm-text-sm imcrm-text-muted-foreground">
                                {__('Captura los filtros, el orden y la búsqueda actuales en una vista nombrada.')}
                            </Dialog.Description>
                        </div>
                        <Dialog.Close asChild>
                            <Button variant="ghost" size="icon" aria-label={__('Cerrar')}>
                                <X className="imcrm-h-4 imcrm-w-4" />
                            </Button>
                        </Dialog.Close>
                    </div>

                    {/* v0.1.504 (F8) — «Describe la vista y la armo», como en ClickUp: el
                        asistente la propone (con vista previa) y la persona confirma. */}
                    <div className="imcrm-mt-4 imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-rounded-lg imcrm-border imcrm-border-dashed imcrm-border-primary/40 imcrm-bg-primary/5 imcrm-p-3" data-tour="view-create-describe">
                        <Label htmlFor="view-describe" className="imcrm-flex imcrm-items-center imcrm-gap-1.5">
                            <Sparkles className="imcrm-h-3.5 imcrm-w-3.5 imcrm-text-primary" aria-hidden />
                            {__('O descríbela y la arma el asistente')}
                        </Label>
                        <div className="imcrm-flex imcrm-gap-2">
                            <Input
                                id="view-describe"
                                value={describe}
                                onChange={(e) => setDescribe(e.target.value)}
                                placeholder={__('Ej.: lo vencido de esta semana por vendedor, en tablero')}
                                data-testid="view-describe"
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && describe.trim() !== '') {
                                        e.preventDefault();
                                        askAssistant();
                                    }
                                }}
                            />
                            <Button type="button" variant="outline" disabled={describe.trim() === ''} onClick={askAssistant} data-testid="view-describe-ask">
                                {__('Pedir')}
                            </Button>
                        </div>
                    </div>

                    <form onSubmit={handleSubmit} className="imcrm-mt-4 imcrm-flex imcrm-flex-col imcrm-gap-4">
                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-tour="view-create-name">
                            <Label htmlFor="view-name">{__('Nombre')}</Label>
                            <Input
                                id="view-name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={__('Ej. Vencidos esta semana')}
                                autoFocus
                            />
                        </div>

                        <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5" data-tour="view-create-types">
                            <Label htmlFor="view-type">{__('Tipo de vista')}</Label>
                            <Select
                                id="view-type"
                                value={type}
                                onChange={(e) => setType(e.target.value as SavedViewType | 'spreadsheet')}
                            >
                                <option value="table">{__('Lista (tabla)')}</option>
                                <option value="spreadsheet">{__('Hoja de cálculo (estilo Excel)')}</option>
                                <option value="kanban" disabled={selectFields.length === 0}>
                                    {selectFields.length === 0
                                        ? __('Kanban (necesitas al menos un campo de selección)')
                                        : __('Kanban')}
                                </option>
                                <option value="calendar" disabled={dateFields.length === 0}>
                                    {dateFields.length === 0
                                        ? __('Calendario (necesitas al menos un campo de fecha)')
                                        : __('Calendario')}
                                </option>
                                <option value="cards">{__('Tarjetas')}</option>
                                <option value="gantt" disabled={dateFields.length === 0}>
                                    {dateFields.length === 0
                                        ? __('Gantt (necesitas al menos un campo de fecha)')
                                        : __('Gantt (línea de tiempo)')}
                                </option>
                                <option value="workload" disabled={personFields.length === 0 || dateFields.length === 0}>
                                    {personFields.length === 0 || dateFields.length === 0
                                        ? __('Carga de trabajo (necesitas un campo Persona y uno de fecha)')
                                        : __('Carga de trabajo (por persona)')}
                                </option>
                            </Select>
                        </div>

                        {type === 'kanban' && (
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                <Label htmlFor="view-group-by">{__('Agrupar por')}</Label>
                                <Select
                                    id="view-group-by"
                                    value={groupByFieldId}
                                    onChange={(e) => setGroupByFieldId(Number(e.target.value))}
                                >
                                    {selectFields.map((f) => (
                                        <option key={f.id} value={f.id}>
                                            {f.label}
                                        </option>
                                    ))}
                                </Select>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                    {__('Las columnas del tablero serán las opciones de este campo (o las personas). Después puedes sumar carriles, totales y reglas desde «Configurar tablero».')}
                                </p>
                            </div>
                        )}

                        {type === 'calendar' && (
                            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                <Label htmlFor="view-date-field">{__('Campo de fecha')}</Label>
                                <Select
                                    id="view-date-field"
                                    value={dateFieldId}
                                    onChange={(e) => setDateFieldId(Number(e.target.value))}
                                >
                                    {dateFields.map((f) => (
                                        <option key={f.id} value={f.id}>
                                            {f.label}
                                        </option>
                                    ))}
                                </Select>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                                    {__('Cada registro aparecerá en el día de este campo.')}
                                </p>
                            </div>
                        )}

                        {type === 'gantt' && (
                            <div className="imcrm-grid imcrm-gap-3 sm:imcrm-grid-cols-2">
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                    <Label htmlFor="view-gantt-start">{__('Fecha de inicio')}</Label>
                                    <Select
                                        id="view-gantt-start"
                                        value={ganttStartId}
                                        onChange={(e) => {
                                            const id = Number(e.target.value);
                                            setGanttStartId(id);
                                            if (ganttEndId === id) setGanttEndId(0);
                                        }}
                                    >
                                        {dateFields.map((f) => (
                                            <option key={f.id} value={f.id}>
                                                {f.label}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                    <Label htmlFor="view-gantt-end">{__('Fecha de fin')}</Label>
                                    <Select id="view-gantt-end" value={ganttEndId} onChange={(e) => setGanttEndId(Number(e.target.value))}>
                                        <option value={0}>{__('Sin fecha de fin (hitos)')}</option>
                                        {dateFields
                                            .filter((f) => f.id !== ganttStartId)
                                            .map((f) => (
                                                <option key={f.id} value={f.id}>
                                                    {f.label}
                                                </option>
                                            ))}
                                    </Select>
                                </div>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground sm:imcrm-col-span-2">
                                    {__('Cada registro es una barra entre esas dos fechas. Después puedes agrupar, colorear y sumar columnas desde «Configurar Gantt».')}
                                </p>
                            </div>
                        )}

                        {type === 'workload' && (
                            <div className="imcrm-grid imcrm-gap-3 sm:imcrm-grid-cols-2">
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 sm:imcrm-col-span-2">
                                    <Label htmlFor="view-workload-person">{__('Persona asignada')}</Label>
                                    <Select id="view-workload-person" value={workloadPersonId} onChange={(e) => setWorkloadPersonId(Number(e.target.value))}>
                                        {personFields.map((f) => (
                                            <option key={f.id} value={f.id}>
                                                {f.label}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                    <Label htmlFor="view-workload-start">{__('Fecha de inicio')}</Label>
                                    <Select
                                        id="view-workload-start"
                                        value={workloadStartId}
                                        onChange={(e) => {
                                            const id = Number(e.target.value);
                                            setWorkloadStartId(id);
                                            if (workloadEndId === id) setWorkloadEndId(0);
                                        }}
                                    >
                                        {dateFields.map((f) => (
                                            <option key={f.id} value={f.id}>
                                                {f.label}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                                    <Label htmlFor="view-workload-end">{__('Fecha de fin')}</Label>
                                    <Select id="view-workload-end" value={workloadEndId} onChange={(e) => setWorkloadEndId(Number(e.target.value))}>
                                        <option value={0}>{__('Sin fecha de fin (una sola fecha)')}</option>
                                        {dateFields
                                            .filter((f) => f.id !== workloadStartId)
                                            .map((f) => (
                                                <option key={f.id} value={f.id}>
                                                    {f.label}
                                                </option>
                                            ))}
                                    </Select>
                                </div>
                                <p className="imcrm-text-xs imcrm-text-muted-foreground sm:imcrm-col-span-2">
                                    {__('Una fila por persona y una columna por semana, frente a su capacidad. Después eliges qué se mide (registros, esfuerzo o tiempo) desde «Configurar carga».')}
                                </p>
                            </div>
                        )}

                        {type === 'cards' && (
                            <CardsConfigPanel
                                fields={fields.data ?? []}
                                cardFieldIds={cardFieldIds}
                                onCardFieldIdsChange={setCardFieldIds}
                                coverFieldId={cardCoverFieldId}
                                onCoverFieldIdChange={setCardCoverFieldId}
                                size={cardSize}
                                onSizeChange={setCardSize}
                            />
                        )}

                        <label className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-text-sm">
                            <input
                                type="checkbox"
                                checked={setDefault}
                                onChange={(e) => setSetDefault(e.target.checked)}
                            />
                            {__('Establecer como vista por defecto')}
                        </label>

                        {(type === 'table' || type === 'spreadsheet') && (
                            <div className="imcrm-rounded-md imcrm-border imcrm-border-dashed imcrm-border-border imcrm-bg-muted/30 imcrm-px-3 imcrm-py-2 imcrm-text-xs imcrm-text-muted-foreground">
                                <span className="imcrm-font-medium imcrm-text-foreground">
                                    {__('Se guardará:')}
                                </span>{' '}
                                {summary}
                            </div>
                        )}

                        {error !== null && (
                            <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                                {error}
                            </div>
                        )}

                        <div className="imcrm-flex imcrm-justify-end imcrm-gap-2">
                            <Dialog.Close asChild>
                                <Button type="button" variant="outline">
                                    {__('Cancelar')}
                                </Button>
                            </Dialog.Close>
                            <Button
                                type="submit"
                                disabled={
                                    name.trim() === '' ||
                                    create.isPending ||
                                    (type === 'kanban' && groupByFieldId <= 0) ||
                                    (type === 'calendar' && dateFieldId <= 0) ||
                                    (type === 'gantt' && ganttStartId <= 0) ||
                                    (type === 'workload' && (workloadPersonId <= 0 || workloadStartId <= 0))
                                }
                            >
                                {create.isPending ? __('Guardando…') : __('Guardar vista')}
                            </Button>
                        </div>
                    </form>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

function describeConfig(config: SavedViewConfig): string {
    const parts: string[] = [];
    if (config.filters && config.filters.length > 0) {
        parts.push(
            sprintf(
                /* translators: %d: number of filters */
                _n('%d filtro', '%d filtros', config.filters.length),
                config.filters.length,
            ),
        );
    }
    if (config.sort && config.sort.length > 0) {
        parts.push(
            sprintf(
                /* translators: %d: number of sorted columns */
                _n('%d columna ordenada', '%d columnas ordenadas', config.sort.length),
                config.sort.length,
            ),
        );
    }
    if (config.search && config.search.trim() !== '') {
        parts.push(
            sprintf(
                /* translators: %s: search query */
                __('búsqueda "%s"'),
                config.search,
            ),
        );
    }
    if (config.group_by_field_id) {
        parts.push(__('agrupación activa'));
    }
    if (config.hidden_columns && config.hidden_columns.length > 0) {
        parts.push(
            sprintf(
                /* translators: %d hidden columns */
                _n('%d columna oculta', '%d columnas ocultas', config.hidden_columns.length),
                config.hidden_columns.length,
            ),
        );
    }
    if (parts.length === 0) return __('sin configuración (vista vacía).');
    return parts.join(', ') + '.';
}
