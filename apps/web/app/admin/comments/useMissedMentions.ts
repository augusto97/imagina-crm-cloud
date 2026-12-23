import { useCallback, useRef } from 'react';
import { type MentionAccess, type RichDoc, type RichNode } from '@imagina-base/shared';

import { useToast } from '@/components/ui/toast';
import { useAskMentionAccess } from '@/hooks/useMentionAccess';
import { __ } from '@/lib/i18n';
import { CAP, useCan, useCanAny } from '@/lib/permissions';

import { openAccessDialog, type AccessRequest } from './accessDialog';
import { missedInDescription, type MentionedNow } from './mentionReach';

/** Lo bastante para leer quién y decidir (el botón se pierde con el aviso). */
const NOTICE_MS = 12_000;

/**
 * ADR-S128 — «No le llegará el aviso», con qué hacer: el botón si quien escribe
 * puede dar acceso, o a quién pedírselo.
 */
export function useMissedMentionToast(): (title: string, text: string, share: AccessRequest) => void {
    const toast = useToast();
    const manages = useCan(CAP.MANAGE_LISTS);
    const edits = useCanAny(CAP.EDIT_RECORDS, CAP.EDIT_OWN_RECORDS);
    return useCallback(
        (title, text, share) => {
            const can = share.kind === 'list' ? manages : edits;
            toast.show({
                variant: 'warning',
                title,
                description: can ? text : `${text} ${__('Pídele a quien administra la lista que le dé acceso.')}`,
                duration: NOTICE_MS,
                ...(can ? { action: { label: __('Dar acceso'), onClick: () => openAccessDialog(share) } } : {}),
            });
        },
        [toast, manages, edits],
    );
}

/** Las personas y equipos mencionados en un documento, con el nombre que se ve. */
export function mentionsIn(doc: RichDoc | null | undefined): MentionedNow {
    const users = new Map<number, string>();
    const teams = new Map<number, string>();
    const walk = (node: RichNode): void => {
        const into = node.type === 'mentionUser' ? users : node.type === 'mentionTeam' ? teams : null;
        if (into) {
            const attrs = (node.attrs ?? {}) as { id?: unknown; label?: unknown };
            const id = Number(attrs.id);
            if (Number.isInteger(id) && id > 0) into.set(id, String(attrs.label ?? '').replace(/^@/, ''));
        }
        for (const child of node.content ?? []) walk(child);
    };
    if (doc) walk(doc);
    const list = (m: Map<number, string>): MentionedNow['users'] => [...m].map(([id, label]) => ({ id, label }));
    return { users: list(users), teams: list(teams) };
}

/**
 * ADR-S128 — La descripción se guarda sola: a quien se SUMA mientras se escribe
 * se le mira una vez (por registro) si puede ver el registro, y se dice ahí
 * mismo. Lo que ya estaba guardado no se vuelve a mirar.
 */
export function useDescriptionMentions(listId: number | undefined, recordId: number): (doc: RichDoc | null, saved: RichDoc | null) => void {
    const ask = useAskMentionAccess();
    const tell = useMissedMentionToast();
    const looked = useRef(new Set<string>());
    return useCallback(
        (doc, saved) => {
            if (listId === undefined) return;
            const now = mentionsIn(doc);
            if (now.users.length === 0 && now.teams.length === 0) return;
            const before = mentionsIn(saved);
            const fresh = (kind: 'users' | 'teams'): MentionedNow['users'] =>
                now[kind].filter(({ id }) => {
                    const key = `${recordId}:${kind}:${id}`;
                    if (looked.current.has(key) || before[kind].some((b) => b.id === id)) return false;
                    looked.current.add(key);
                    return true;
                });
            const added = { users: fresh('users'), teams: fresh('teams') };
            if (added.users.length === 0 && added.teams.length === 0) return;
            void ask(listId, recordId).then((access: MentionAccess | undefined) => {
                const missed = access ? missedInDescription(access, added) : null;
                if (missed === null) return;
                tell(
                    __('Falta avisar'),
                    `${missed.text} ${__('Si le das acceso, menciónale otra vez para que le llegue.')}`,
                    missed.share === 'record' ? { kind: 'record', listId, recordId } : { kind: 'list', listId },
                );
            });
        },
        [ask, tell, listId, recordId],
    );
}
