import { Suspense } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { mentionAccessKeys } from '@/hooks/useMentionAccess';
import { useList } from '@/hooks/useLists';
import { lazyWithReload } from '@/lib/lazyWithReload';

import { closeAccessDialog, useAccessDialog } from './accessDialog';

const ListShareDialog = lazyWithReload(() => import('@/admin/records/ShareDialog').then((m) => ({ default: m.ShareDialog })));
const RecordShareDialog = lazyWithReload(() => import('@/admin/guests/RecordShareButton').then((m) => ({ default: m.RecordShareDialog })));

/** ADR-S128 — El «Compartir» que abre el botón de un aviso, esté donde esté la persona. */
export function AccessDialogHost(): JSX.Element | null {
    const request = useAccessDialog((s) => s.request);
    const qc = useQueryClient();
    const list = useList(request?.kind === 'list' ? String(request.listId) : undefined);
    const close = (): void => {
        closeAccessDialog();
        void qc.invalidateQueries({ queryKey: mentionAccessKeys.all });
    };
    if (request === null) return null;
    if (request.kind === 'record') {
        return (
            <Suspense fallback={null}>
                <RecordShareDialog listId={request.listId} recordId={request.recordId} onClose={close} />
            </Suspense>
        );
    }
    if (!list.data) return null;
    return (
        <Suspense fallback={null}>
            <ListShareDialog
                open
                onOpenChange={(o) => !o && close()}
                listId={list.data.id}
                listName={list.data.name}
                listSlug={list.data.slug}
                listIcon={list.data.icon}
                listColor={list.data.color}
                canPublish
            />
        </Suspense>
    );
}
