import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';

import { useFields } from '@/hooks/useFields';
import { useList } from '@/hooks/useLists';
import { useRecord, useRecords } from '@/hooks/useRecords';
import { __ } from '@/lib/i18n';
import { loadFailed } from '@/lib/queryState';
import type { RecordEntity } from '@/types/record';

import { safeDesignBack } from '../recordModalMode';
import { useRecordLayout } from '../useRecordLayout';
import { LayoutEditor } from './LayoutEditor';

/**
 * v0.1.231 — Ruta del editor de la ficha (`/lists/:slug/template-editor`).
 * Espera lista, campos y la plantilla de arranque (la guardada, la
 * convertida del editor anterior o la automática) y monta el editor UNA vez
 * con esa foto: lo que llegue después del servidor no pisa lo que se está
 * diseñando.
 */
export function RecordLayoutEditorPage(): JSX.Element {
    const { listSlug } = useParams<{ listSlug: string }>();
    // v0.1.470 — «Diseñar esta ficha» desde un registro: ese registro de
    // muestra (`?record=`) y, al salir, la vuelta a donde se estaba (`?back=`).
    const [params] = useSearchParams();
    const wantedId = Number(params.get('record'));
    const recordId = Number.isInteger(wantedId) && wantedId > 0 ? wantedId : undefined;
    const backHref = safeDesignBack(params.get('back')) ?? undefined;
    const list = useList(listSlug);
    const fields = useFields(list.data?.id);
    const wanted = useRecord(list.data?.id, recordId);
    const sample = useRecords(recordId === undefined || wanted.isError ? list.data?.id : undefined, { page: 1, per_page: 1 });

    if (loadFailed(list)) {
        return <p className="imcrm-p-6 imcrm-text-sm imcrm-text-destructive">{__('No se pudo cargar la lista.')}</p>;
    }
    if (!list.data || !fields.data || sample.isLoading || (recordId !== undefined && wanted.isLoading)) return <Loading />;
    return (
        <Loaded
            key={list.data.id}
            list={list.data}
            fields={fields.data}
            sample={wanted.data ?? sample.data?.data[0] ?? null}
            backHref={backHref}
        />
    );
}

function Loaded({
    list,
    fields,
    sample,
    backHref,
}: Pick<Parameters<typeof LayoutEditor>[0], 'list' | 'fields'> & { sample: RecordEntity | null; backHref?: string }): JSX.Element {
    const { layout, origin } = useRecordLayout(list, fields);
    // La foto de arranque se toma una sola vez.
    const [initial, setInitial] = useState(layout);
    useEffect(() => {
        if (initial === null && layout !== null) setInitial(layout);
    }, [initial, layout]);
    const placeholder = useMemo<RecordEntity>(
        () => ({
            id: 0,
            fields: {},
            relations: {},
            parent_id: null,
            subtask_count: 0,
            has_description: false,
            created_by: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        }),
        [],
    );
    if (initial === null) return <Loading />;
    return <LayoutEditor list={list} fields={fields} initial={initial} origin={origin} initialRecord={sample ?? placeholder} backHref={backHref} />;
}

function Loading(): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-items-center imcrm-gap-2 imcrm-p-10 imcrm-text-sm imcrm-text-muted-foreground">
            <Loader2 className="imcrm-h-4 imcrm-w-4 imcrm-animate-spin" /> {__('Abriendo el editor…')}
        </div>
    );
}
