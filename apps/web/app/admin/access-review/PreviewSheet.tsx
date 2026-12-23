import { useState } from 'react';
import { Eye, EyeOff, Lock, Pencil } from 'lucide-react';
import type { AccessReviewList } from '@imagina-base/shared';

import { LoadError } from '@/components/LoadError';
import { EmptyState } from '@/components/ui/empty-state';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAccessPreview } from '@/hooks/useAccessReview';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { __, _n, sprintf } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import { formatNumber } from '@/lib/tenantFormat';
import { cn } from '@/lib/utils';

import { Pager, SearchBox } from './PeopleTab';

/**
 * «Ver como…»: la lista con los registros y campos que alcanza ESA persona. Sólo
 * mirar: el pedido es de quien administra, calculado con el acceso de la otra
 * persona; no hay sesión ajena, ni queda nada a su nombre.
 */
export function PreviewSheet({ userId, personName, list, onClose }: { userId: number; personName: string; list: AccessReviewList; onClose: () => void }): JSX.Element {
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const query = useDebouncedValue(q.trim(), 300);
    const preview = useAccessPreview(userId, list.list_id, query, page);
    const data = preview.data;
    return (
        <Sheet open onOpenChange={(o) => !o && onClose()}>
            <SheetContent className="sm:imcrm-w-[min(1040px,94vw)]" data-testid="access-preview-sheet">
                <SheetHeader>
                    <div className="imcrm-min-w-0 imcrm-pr-8">
                        <SheetTitle className="imcrm-flex imcrm-items-center imcrm-gap-2">
                            <Eye className="imcrm-h-4 imcrm-w-4 imcrm-shrink-0 imcrm-text-muted-foreground" aria-hidden />
                            <span className="imcrm-min-w-0">{sprintf(__('Así ve %1$s la lista «%2$s»'), personName, list.name)}</span>
                        </SheetTitle>
                        <SheetDescription>{__('Sólo para mirar: sigues con tu cuenta y nada queda a nombre de esta persona.')}</SheetDescription>
                    </div>
                </SheetHeader>
                <SheetBody className="imcrm-flex imcrm-flex-col imcrm-gap-3">
                    {data && data.hidden_fields.length > 0 && (
                        <p className="imcrm-rounded-md imcrm-bg-muted/60 imcrm-px-3 imcrm-py-2 imcrm-text-sm" data-testid="access-preview-hidden">
                            <span className="imcrm-font-medium">{__('No ve estos campos:')}</span> {data.hidden_fields.join(', ')}
                        </p>
                    )}
                    {(q !== '' || (data?.total ?? 1) > 0) && (
                        <SearchBox
                            value={q}
                            onChange={(v) => {
                                setQ(v);
                                setPage(1);
                            }}
                            label={__('Buscar en lo que ve')}
                        />
                    )}
                    {loadFailed(preview) && <LoadError query={preview} title={__('No se pudo cargar la lista')} />}
                    {!data && !preview.isError && <div className="imcrm-h-64 imcrm-animate-pulse imcrm-rounded-lg imcrm-bg-muted/40" />}
                    {data?.total === 0 && <EmptyState icon={EyeOff} title={query ? __('Nada coincide con esa búsqueda') : __('Hoy no ve ningún registro de esta lista')} description={query ? undefined : __('Puede abrir la lista, pero ninguno de los registros está a su alcance.')} />}
                    {data && data.total > 0 && (
                        <p className="imcrm-text-xs imcrm-text-muted-foreground" aria-live="polite">
                            {sprintf(_n('%s registro a su alcance', '%s registros a su alcance', data.total), formatNumber(data.total))}
                        </p>
                    )}
                    {data && data.rows.length > 0 && (
                        <div className={cn('imcrm-min-h-0 imcrm-overflow-auto imcrm-rounded-lg imcrm-border imcrm-border-border', preview.isPlaceholderData && 'imcrm-opacity-60')} tabIndex={0} role="region" aria-label={sprintf(__('Registros de «%s»'), list.name)}>
                            <table className="imcrm-w-full imcrm-border-collapse imcrm-text-sm">
                                <thead className="imcrm-sticky imcrm-top-0 imcrm-bg-card">
                                    <tr className="imcrm-text-left imcrm-text-xs imcrm-text-muted-foreground [&>th]:imcrm-h-9 [&>th]:imcrm-whitespace-nowrap [&>th]:imcrm-border-b [&>th]:imcrm-border-border [&>th]:imcrm-px-3 [&>th]:imcrm-font-medium">
                                        <th>{__('Puede')}</th>
                                        {data.columns.map((c) => (
                                            <th key={c.id}>
                                                {c.label}
                                                {c.readonly && (
                                                    <span title={__('No puede cambiar este campo')}>
                                                        <Lock className="imcrm-ml-1 imcrm-inline imcrm-h-3 imcrm-w-3" aria-hidden />
                                                        <span className="imcrm-sr-only"> {__('(sólo lectura)')}</span>
                                                    </span>
                                                )}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="imcrm-divide-y imcrm-divide-border">
                                    {data.rows.map((r) => (
                                        <tr key={r.id} className="[&>td]:imcrm-px-3 [&>td]:imcrm-py-2">
                                            <td className="imcrm-whitespace-nowrap imcrm-text-xs imcrm-text-muted-foreground">
                                                <span className="imcrm-inline-flex imcrm-items-center imcrm-gap-1.5">
                                                    {r.can_edit ? <Pencil className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden /> : <Eye className="imcrm-h-3.5 imcrm-w-3.5" aria-hidden />}
                                                    {r.can_edit ? (r.can_delete ? __('Editar y eliminar') : __('Editar')) : r.can_delete ? __('Ver y eliminar') : __('Sólo ver')}
                                                </span>
                                            </td>
                                            {r.cells.map((cell, i) => (
                                                <td key={data.columns[i]?.id ?? i} className="imcrm-max-w-[16rem] imcrm-truncate" title={cell}>
                                                    {cell}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {data && <Pager page={data.page} total={data.total} size={data.page_size} onPage={setPage} busy={preview.isPlaceholderData} />}
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}
