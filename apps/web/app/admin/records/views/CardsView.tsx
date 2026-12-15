import { useMemo } from 'react';

import { useRecordFinished } from '../doneRuleContext';
import { renderCellValue } from '@/admin/records/renderCellValue';
import { useAttachments } from '@/hooks/useAttachments';
import { withThumbWidth } from '@/lib/fileThumbs';
import { colorFromString, pickPrimaryField } from '@/lib/recordCategorize';
import { __ } from '@/lib/i18n';
import { LayoutGrid } from 'lucide-react';
import { EmptyState, NewRecordAction } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';
import type { FieldEntity } from '@/types/field';
import type { RecordEntity } from '@/types/record';
import { proxiedImageUrl } from '@/lib/imageProxy';

/**
 * Vista Cards (Fase 12.A+): grid de tarjetas. Cada tarjeta muestra:
 *  - Imagen de portada opcional (del `coverField` configurado, tipo file).
 *  - Sin portada: avatar chico junto al título (v0.1.252).
 *  - Título grande con el valor del primary field del record.
 *  - Hasta N campos extra (los configurados en `extraFields`) abajo
 *    con label inline.
 *
 * Click en una card abre el drawer del record — mismo flujo que la
 * TableView. La densidad de columnas (compact/comfortable/spacious)
 * se ajusta via CSS grid auto-fill.
 *
 * En 12.A acepta props pre-resueltas (los IDs ya mapeados a
 * FieldEntity). En 12.B sumamos editor de config en SaveViewDialog
 * y el wireup desde RecordsPage.
 */
interface CardsViewProps {
    fields: FieldEntity[];
    records: RecordEntity[];
    /** Fields a mostrar en cada card debajo del título. Si está vacío,
     * se omiten — solo se muestra el título. */
    extraFields: FieldEntity[];
    /** Field tipo `file` cuya URL se usa como portada. Si null, se
     * muestra el avatar colorizado. */
    coverField: FieldEntity | null;
    /** Densidad del grid. */
    size?: 'compact' | 'comfortable' | 'spacious';
    onCardClick: (record: RecordEntity) => void;
    /** v0.1.509 (K2) — «Nuevo registro» en la vista vacía (si se puede crear). */
    onAddRecord?: () => void;
}

const SIZE_CLASSES: Record<NonNullable<CardsViewProps['size']>, string> = {
    compact: 'imcrm-grid-cols-[repeat(auto-fill,minmax(180px,1fr))]',
    comfortable: 'imcrm-grid-cols-[repeat(auto-fill,minmax(240px,1fr))]',
    spacious: 'imcrm-grid-cols-[repeat(auto-fill,minmax(320px,1fr))]',
};

export function CardsView({
    fields,
    records,
    extraFields,
    coverField,
    size = 'comfortable',
    onCardClick,
    onAddRecord,
}: CardsViewProps): JSX.Element {
    const primary = useMemo(() => pickPrimaryField(fields), [fields]);

    // Resolución batch de attachment IDs → URLs. Cuando coverField
    // está set, recolectamos todos los IDs de cover de los records
    // visibles en un solo fetch a /files?ids=... (ADR-S16).
    const coverIds = useMemo(() => {
        if (! coverField || coverField.type === 'url') return [];
        return records
            .map((r) => normalizeAttachmentId(r.fields[coverField.slug]))
            .filter((id): id is number => id !== null && id > 0);
    }, [records, coverField]);

    const attachments = useAttachments(coverIds);

    if (records.length === 0) {
        return (
            <EmptyState
                icon={LayoutGrid}
                title={__('No hay registros para mostrar')}
                description={__('Cuando la lista tenga registros (o cambies los filtros), aparecen aquí como tarjetas.')}
                action={onAddRecord ? <NewRecordAction onClick={onAddRecord} /> : undefined}
            />
        );
    }

    return (
        <div className={cn('imcrm-grid imcrm-gap-3', SIZE_CLASSES[size])}>
            {records.map((rec) => {
                const coverId = coverField && coverField.type !== 'url' ? normalizeAttachmentId(rec.fields[coverField.slug]) : null;
                const cover = coverId !== null ? attachments.data?.get(coverId) ?? null : null;
                // v0.1.210 — portada desde un enlace de imagen: por el proxy (CSP `img-src 'self'`).
                const urlCover = coverField?.type === 'url' ? proxiedImageUrl(rec.fields[coverField.slug]) : null;
                return (
                    <Card
                        key={rec.id}
                        record={rec}
                        primaryField={primary}
                        extraFields={extraFields}
                        // v0.1.426 — la portada se pide achicada (nunca el original de 4 MB);
                        // un archivo que no es imagen no tiene portada.
                        coverUrl={urlCover ?? (cover?.thumbUrl !== undefined ? withThumbWidth(cover.thumbUrl, 640) : null)}
                        onClick={() => onCardClick(rec)}
                    />
                );
            })}
        </div>
    );
}

function normalizeAttachmentId(value: unknown): number | null {
    if (value == null || value === '' || value === 0) return null;
    if (typeof value === 'number') return value > 0 ? value : null;
    if (typeof value === 'string') {
        const n = parseInt(value, 10);
        return Number.isFinite(n) && n > 0 ? n : null;
    }
    if (Array.isArray(value) && value.length > 0) {
        return normalizeAttachmentId(value[0]);
    }
    return null;
}

function Card({
    record,
    primaryField,
    extraFields,
    coverUrl,
    onClick,
}: {
    record: RecordEntity;
    primaryField: FieldEntity | null;
    extraFields: FieldEntity[];
    coverUrl: string | null;
    onClick: () => void;
}): JSX.Element {
    // v0.1.502 (A17) — terminado: su fecha vencida no va en rojo.
    const finished = useRecordFinished(record);
    const title = primaryField ? String(record.fields[primaryField.slug] ?? '') : '';
    const displayTitle = title || `#${record.id}`;
    const avatarBg = colorFromString(displayTitle);
    const initials = makeInitials(displayTitle);
    const rows = extraFields.filter((f) => !isEmptyValue(record.fields[f.slug]));

    // v0.1.252 — sin portada, la tarjeta ya no es un bloque de color con
    // iniciales que ocupa la mitad (parecía un juguete y no decía nada):
    // un avatar chico junto al título y los DATOS del registro abajo.
    return (
        <button
            type="button"
            onClick={onClick}
            data-tour="records-row"
            className="imcrm-group imcrm-flex imcrm-flex-col imcrm-overflow-hidden imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-text-left imcrm-shadow-imcrm-sm imcrm-transition-[box-shadow,border-color] hover:imcrm-border-foreground/20 hover:imcrm-shadow-imcrm-md focus:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-primary focus-visible:imcrm-ring-offset-2"
        >
            {coverUrl && (
                <div
                    className="imcrm-relative imcrm-aspect-[16/9] imcrm-w-full imcrm-bg-muted"
                    style={{ backgroundImage: `url("${coverUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }}
                    aria-hidden
                />
            )}

            <div className="imcrm-flex imcrm-flex-1 imcrm-flex-col imcrm-gap-2.5 imcrm-p-3">
                <div className="imcrm-flex imcrm-items-start imcrm-gap-2.5">
                    {!coverUrl && (
                        <span
                            className="imcrm-flex imcrm-h-8 imcrm-w-8 imcrm-shrink-0 imcrm-items-center imcrm-justify-center imcrm-rounded-md imcrm-text-[11px] imcrm-font-semibold"
                            style={{
                                backgroundColor: `color-mix(in srgb, ${avatarBg} 16%, transparent)`,
                                color: `color-mix(in srgb, ${avatarBg} 75%, hsl(var(--imcrm-foreground)))`,
                            }}
                            aria-hidden
                        >
                            {initials}
                        </span>
                    )}
                    <div className="imcrm-min-w-0 imcrm-flex-1">
                        <h3 className="imcrm-line-clamp-2 imcrm-text-sm imcrm-font-semibold imcrm-leading-snug imcrm-tracking-tight imcrm-text-foreground">
                            {displayTitle}
                        </h3>
                        <span className="imcrm-text-[11px] imcrm-tabular-nums imcrm-text-muted-foreground">#{record.id}</span>
                    </div>
                </div>
                {rows.length > 0 && (
                    <dl className="imcrm-flex imcrm-flex-col imcrm-gap-1.5 imcrm-border-t imcrm-border-border/70 imcrm-pt-2.5 imcrm-text-xs">
                        {rows.map((f) => (
                            <div key={f.id} className="imcrm-flex imcrm-min-h-[20px] imcrm-items-center imcrm-gap-2">
                                <dt className="imcrm-w-[40%] imcrm-shrink-0 imcrm-truncate imcrm-text-muted-foreground">
                                    {f.label}
                                </dt>
                                <dd className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-text-foreground">
                                    {renderCellValue(f, record.fields[f.slug], { finished })}
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </button>
    );
}

function isEmptyValue(raw: unknown): boolean {
    return raw == null || raw === '' || (Array.isArray(raw) && raw.length === 0);
}

function makeInitials(title: string): string {
    const words = title.trim().split(/\s+/).slice(0, 2);
    if (words.length === 0) return '?';
    return words.map((w) => w.charAt(0).toUpperCase()).join('');
}
