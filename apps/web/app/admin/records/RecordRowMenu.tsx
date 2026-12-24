import { useRef, useState } from 'react';
import {
    ArrowDownToLine,
    Check,
    ClipboardPaste,
    Columns3,
    Copy,
    CopyPlus,
    Eraser,
    Hash,
    Link2,
    ListTree,
    PencilLine,
    QrCode,
    Redo2,
    Scissors,
    SquareArrowOutUpRight,
    Trash2,
    Undo2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { useConfirm } from '@/components/ui/confirm-dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/toast';
import { RecordQrDialog } from '@/admin/qr/RecordQrButton';
import { useDeleteRecord } from '@/hooks/useRecords';
import { copyText } from '@/lib/copyText';
import { useIsGuest } from '@/lib/guest';
import { recordTitleFor, useTrashedToast } from '@/hooks/useTrash';
import { __, sprintf } from '@/lib/i18n';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';

import { useQuickDuplicate } from './bulk/useQuickDuplicate';
import { shortcutLabel, type GridMenuActions } from './grid/useGridController';
import { useRecordReachFn } from './listAccess';
import { mirrorSourceOf, recordGoneInSource, useStoreRules } from './storeRules';

/** Dónde se abrió el menú y sobre qué registro. */
export interface RowMenuTarget {
    record: RecordEntity;
    x: number;
    y: number;
    /** v0.1.294 — el click derecho fue sobre una celda: el menú suma las acciones de celdas. */
    cell?: boolean;
}

interface RecordRowMenuProps {
    target: RowMenuTarget | null;
    onClose: () => void;
    listId: number;
    listSlug: string;
    fields: FieldEntity[];
    /** Abre el registro (modal o página) — mismo destino que el click. */
    onOpen: (record: RecordEntity) => void;
    /** Alta de campo desde el menú; si no se pasa, la opción no aparece. */
    onAddColumn?: () => void;
    /** Abre el alta de una SUBTAREA de este registro (v0.1.132). */
    onCreateSubtask?: (record: RecordEntity) => void;
    canDelete: boolean;
    canCreate: boolean;
    /** v0.1.294 — acciones de las celdas elegidas (copiar, cortar, pegar…). */
    cellActions?: GridMenuActions | null;
}

/** El atajo a la derecha de un ítem del menú. */
function Shortcut({ children }: { children: string }): JSX.Element {
    return <span className="imcrm-ml-auto imcrm-pl-6 imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground">{children}</span>;
}

/** Botón de la franja de arriba (cortar, copiar…): ícono con su nombre corto. */
function Tool({
    icon: Icon,
    label,
    title,
    shortcut,
    onSelect,
    disabled,
}: {
    icon: LucideIcon;
    label: string;
    title?: string;
    shortcut: string;
    onSelect: () => void;
    disabled?: boolean;
}): JSX.Element {
    const full = `${title ?? label} (${shortcut})`;
    return (
        <DropdownMenuItem onSelect={onSelect} disabled={disabled} title={full} aria-label={title ?? label} className="imcrm-flex-col imcrm-justify-center imcrm-gap-1 imcrm-px-1 imcrm-py-2">
            <Icon className="imcrm-h-4 imcrm-w-4" aria-hidden />
            <span className="imcrm-text-[11px] imcrm-leading-none imcrm-text-muted-foreground">{label}</span>
        </DropdownMenuItem>
    );
}

/**
 * Menú contextual de una fila (v0.1.129) — click DERECHO sobre el registro,
 * como en ClickUp.
 *
 * Sólo entran acciones que existen de verdad en la app; el menú de ClickUp
 * trae cosas que aquí no tienen equivalente (seguir la tarea, recordatorios,
 * combinar, tipo de tarea) y ponerlas apagadas sería peor que no ponerlas.
 *
 * El menú se ancla a un punto FIJO del viewport: Radix necesita un trigger,
 * así que se renderiza uno de 0×0 en las coordenadas del click. Es la forma
 * de tener un menú contextual sin reimplementar el posicionamiento, el
 * teclado y el cierre por click afuera.
 */
export function RecordRowMenu({
    target,
    onClose,
    listId,
    listSlug,
    fields,
    onOpen,
    onAddColumn,
    onCreateSubtask,
    canDelete,
    canCreate,
    cellActions,
}: RecordRowMenuProps): JSX.Element | null {
    const duplicateRecords = useQuickDuplicate(listId);
    const remove = useDeleteRecord(listId);
    const storeRules = useStoreRules();
    const confirm = useConfirm();
    const toast = useToast();
    const trashed = useTrashedToast();
    const [copied, setCopied] = useState<'link' | 'id' | null>(null);
    // v0.1.344 — el diálogo del QR sobrevive al cierre del menú.
    const [qrFor, setQrFor] = useState<number | null>(null);
    const isGuest = useIsGuest();
    const reachOf = useRecordReachFn();
    /**
     * v0.1.461 — Una opción que abre un diálogo (el alta de una subtarea, el
     * registro, el QR, una columna, confirmar el borrado) se abre cuando el
     * menú ya soltó el foco, y al cerrarse el menú el foco NO vuelve a la
     * tabla ni al disparador: si no, la trampa de foco del menú le robaba el
     * cursor al título (quedaba en «Cerrar» y el primer espacio cerraba el
     * alta) o el foco rebotaba y seleccionaba lo ya escrito (la letra
     * siguiente lo reemplazaba). Mismo arreglo que «Nuevo registro ▾».
     */
    const opensDialog = useRef(false);
    const thenOpen = (open: () => void): void => {
        opensDialog.current = true;
        window.setTimeout(open, 0);
    };
    const qrDialog =
        qrFor !== null ? <RecordQrDialog listId={listId} recordId={qrFor} fields={fields} onClose={() => setQrFor(null)} /> : null;

    if (target === null) return qrDialog;
    const record = target.record;
    // v0.1.336 — en una lista de la tienda o del sitio sólo se quita lo que la fuente ya borró.
    const gone = recordGoneInSource(storeRules, record);
    // v0.1.525 — ni se ofrece borrar un registro que su acceso a la lista no le deja.
    const allowDelete = canDelete && reachOf(record).delete && (storeRules === null || gone);
    const source = mirrorSourceOf(storeRules);

    const recordUrl = `${window.location.origin}${window.location.pathname}#/lists/${listSlug}/records/${record.id}`;

    const copy = async (text: string, which: 'link' | 'id'): Promise<void> => {
        try {
            await copyText(text);
            setCopied(which);
            toast.success(which === 'link' ? __('Enlace copiado') : __('ID copiado'));
            setTimeout(() => setCopied(null), 1500);
        } catch {
            /* portapapeles bloqueado — no-op */
        }
    };

    /**
     * Duplicar (v0.1.340): un clic, sin diálogo. Lo hace el servidor (copia
     * los campos que se escriben a mano —no calculados, archivos ni vínculos—
     * y deja la copia en el mismo nivel: una subtarea queda como subtarea del
     * mismo registro). Un aviso que se cierra solo dice cómo salió, con
     * «Deshacer».
     */
    const duplicate = (includeSubtasks: boolean): void => {
        void duplicateRecords([record.id], { includeSubtasks });
    };

    const del = async (): Promise<void> => {
        const ok = await confirm(
            gone && source
                ? {
                      title: __('¿Quitarlo de la app?'),
                      description: sprintf(
                          __('Ya se borró en %s. Va a la papelera de la app con sus subtareas (puedes recuperarlo durante 30 días) y deja de contar para tu plan. Si vuelve a aparecer allá, vuelve solo.'),
                          source,
                      ),
                      confirmLabel: __('Quitar de la app'),
                      destructive: true,
                  }
                : {
                      title: __('¿Eliminar este registro?'),
                      description: sprintf(
                          /* translators: %d: record id */
                          __('Va a la papelera con sus subtareas: puedes recuperarlo durante 30 días. (#%d)'),
                          record.id,
                      ),
                      confirmLabel: __('Eliminar'),
                      destructive: true,
                  },
        );
        if (!ok) return;
        await remove.mutateAsync({ id: record.id });
        trashed({ type: 'record', id: record.id, name: recordTitleFor(fields, record.fields) });
    };

    return (
        <>
            <DropdownMenu
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <DropdownMenuTrigger asChild>
                <span
                    aria-hidden
                    style={{
                        position: 'fixed',
                        left: target.x,
                        top: target.y,
                        width: 0,
                        height: 0,
                    }}
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="start"
                sideOffset={2}
                className="imcrm-min-w-[15rem]"
                data-testid="imcrm-row-menu"
                // Sobre celdas el foco vuelve a la TABLA (no al disparador
                // invisible del menú): así Ctrl+V / flechas siguen andando.
                onCloseAutoFocus={(e) => {
                    if (opensDialog.current) {
                        opensDialog.current = false;
                        e.preventDefault();
                        return;
                    }
                    if (!target.cell || !cellActions) return;
                    e.preventDefault();
                    cellActions.restoreFocus();
                }}
            >
                {target.cell && cellActions && (
                    <>
                        <DropdownMenuLabel className="imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{cellActions.summary}</DropdownMenuLabel>
                        {/* v0.1.529 — lo de siempre, arriba y de un vistazo; el resto del menú queda corto. */}
                        <div className="imcrm-grid imcrm-grid-cols-4 imcrm-gap-0.5 imcrm-pb-0.5" data-testid="imcrm-row-menu-tools">
                            <Tool icon={Scissors} label={__('Cortar')} shortcut={shortcutLabel('X')} onSelect={cellActions.cut} disabled={!cellActions.canEdit} />
                            <Tool icon={Copy} label={__('Copiar')} shortcut={shortcutLabel('C')} onSelect={cellActions.copy} />
                            <Tool icon={ClipboardPaste} label={__('Pegar')} shortcut={shortcutLabel('V')} onSelect={cellActions.paste} disabled={!cellActions.canEdit && !canCreate} />
                            <Tool icon={Eraser} label={__('Borrar')} title={__('Borrar contenido')} shortcut={__('Supr')} onSelect={cellActions.clear} disabled={!cellActions.canEdit} />
                        </div>
                        {cellActions.editable && (
                            <DropdownMenuItem onSelect={cellActions.edit}>
                                <PencilLine className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Editar celda')}
                                <Shortcut>Enter</Shortcut>
                            </DropdownMenuItem>
                        )}
                        {cellActions.multiRow && (
                            <DropdownMenuItem onSelect={cellActions.fillDown} disabled={!cellActions.canEdit}>
                                <ArrowDownToLine className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Rellenar hacia abajo')}
                                <Shortcut>{shortcutLabel('D')}</Shortcut>
                            </DropdownMenuItem>
                        )}
                        {cellActions.canUndo && (
                            <DropdownMenuItem onSelect={cellActions.undo}>
                                <Undo2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Deshacer')}
                                <Shortcut>{shortcutLabel('Z')}</Shortcut>
                            </DropdownMenuItem>
                        )}
                        {cellActions.canRedo && (
                            <DropdownMenuItem onSelect={cellActions.redo}>
                                <Redo2 className="imcrm-h-3.5 imcrm-w-3.5" />
                                {__('Rehacer')}
                                <Shortcut>{shortcutLabel('Y')}</Shortcut>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="imcrm-text-xs imcrm-font-medium imcrm-text-muted-foreground">{__('Registro')}</DropdownMenuLabel>
                    </>
                )}
                <DropdownMenuItem onSelect={() => thenOpen(() => onOpen(record))}>
                    <SquareArrowOutUpRight className="imcrm-h-3.5 imcrm-w-3.5" />
                    {__('Abrir registro')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copy(recordUrl, 'link')}>
                    {copied === 'link' ? (
                        <Check className="imcrm-h-3.5 imcrm-w-3.5" />
                    ) : (
                        <Link2 className="imcrm-h-3.5 imcrm-w-3.5" />
                    )}
                    {__('Copiar enlace')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copy(String(record.id), 'id')}>
                    {copied === 'id' ? (
                        <Check className="imcrm-h-3.5 imcrm-w-3.5" />
                    ) : (
                        <Hash className="imcrm-h-3.5 imcrm-w-3.5" />
                    )}
                    {__('Copiar ID')}
                </DropdownMenuItem>
                {!isGuest && (
                    <DropdownMenuItem onSelect={() => thenOpen(() => setQrFor(record.id))} data-testid="imcrm-row-menu-qr">
                        <QrCode className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Código QR')}
                    </DropdownMenuItem>
                )}

                {(canCreate || onAddColumn) && <DropdownMenuSeparator />}
                {canCreate && onCreateSubtask && record.parent_id === null && (
                    <DropdownMenuItem onSelect={() => thenOpen(() => onCreateSubtask(record))} data-testid="imcrm-row-menu-subtask">
                        <ListTree className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Crear subtarea')}
                    </DropdownMenuItem>
                )}
                {canCreate && record.subtask_count > 0 ? (
                    <>
                        <DropdownMenuItem onSelect={() => duplicate(true)} data-testid="imcrm-row-menu-duplicate">
                            <CopyPlus className="imcrm-h-3.5 imcrm-w-3.5" />
                            {__('Duplicar con sus subtareas')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => duplicate(false)} data-testid="imcrm-row-menu-duplicate-alone">
                            <CopyPlus className="imcrm-h-3.5 imcrm-w-3.5" />
                            {__('Duplicar sin subtareas')}
                        </DropdownMenuItem>
                    </>
                ) : (
                    canCreate && (
                        <DropdownMenuItem onSelect={() => duplicate(false)} data-testid="imcrm-row-menu-duplicate">
                            <CopyPlus className="imcrm-h-3.5 imcrm-w-3.5" />
                            {__('Duplicar')}
                        </DropdownMenuItem>
                    )
                )}
                {onAddColumn && (
                    <DropdownMenuItem onSelect={() => thenOpen(onAddColumn)}>
                        <Columns3 className="imcrm-h-3.5 imcrm-w-3.5" />
                        {__('Agregar una columna')}
                    </DropdownMenuItem>
                )}

                {allowDelete && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem danger onSelect={() => thenOpen(() => void del())} data-testid="imcrm-row-menu-delete">
                            <Trash2 className="imcrm-h-3.5 imcrm-w-3.5" />
                            {gone ? __('Quitar de la app') : __('Eliminar')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
            {qrDialog}
        </>
    );
}
