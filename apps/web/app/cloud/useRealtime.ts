import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    RT_EVENT_INVALIDATE,
    RT_EVENT_JOIN,
    rtInvalidateSchema,
    type RtInvalidate,
} from '@imagina-base/shared';
import { io, type Socket } from 'socket.io-client';
import { useSession } from '@/cloud/session';
import { presence } from '@/lib/presence/presenceClient';
import { SESSION_RENEWED } from '@/lib/safety/store';
import { createRealtimeInvalidator, mergeRtEvents } from '@/cloud/realtimeInvalidate';

/**
 * v0.1.525 — Cuánto esperar para ponerse al día tras un corte: al azar, porque
 * cuando el servidor se actualiza todas las pestañas vuelven a la vez.
 */
const CATCH_UP_MIN_MS = 500;
const CATCH_UP_SPREAD_MS = 6000;
/** El servidor cerró el socket (sesión vencida, le quitaron el acceso): socket.io no reintenta solo. */
const KICKED_RETRY_MS = 30_000;

/**
 * Realtime por invalidación push (STANDALONE §7). Conecta el socket (auth por
 * la cookie de sesión), se une a la room del workspace activo y, ante cada
 * evento, invalida la query de TanStack correspondiente → re-fetch → la UI se
 * actualiza sola cuando OTRO usuario (u otra pestaña) muta datos.
 *
 * Las claves invalidadas son las FACTORIES del fork (`recordsKeys`,
 * `fieldsKeys`, `listsKeys`, `viewsKeys`) — regla de oro nº 7: un solo
 * identificador canónico (el id numérico, como `String(id)` en el índice 1).
 * Se monta en `AdminCloudApp` (la versión anterior solo la usaba el shell
 * viejo, con claves que el fork no usa → el realtime quedaba desconectado).
 */
export function useRealtime(): void {
    const tenantId = useSession((s) => s.activeTenantId);
    const qc = useQueryClient();

    useEffect(() => {
        if (tenantId === null) return;

        // Mismo origen que el HTTP (el dev server proxya /socket.io al backend).
        const socket: Socket = io({ withCredentials: true, path: '/socket.io' });

        // ADR-S128 — la presencia empieza cuando el servidor nos dejó entrar.
        let mounted = true;
        const join = () =>
            socket.emit(RT_EVENT_JOIN, { tenantId }, (res?: { ok?: boolean }) => {
                if (mounted && res?.ok === true) presence.connect(socket);
            });

        // Qué se vuelve a pedir con cada aviso (y cuándo NO): `realtimeInvalidate`.
        const invalidator = createRealtimeInvalidator(qc);
        const invalidate = (ev: RtInvalidate): void => invalidator.handle(ev);

        // v0.1.525 — lo que pasó durante un corte no se avisa después: al
        // RECONECTAR se vuelve a pedir lo que está a la vista. En la primera
        // conexión no (la pantalla se acaba de cargar).
        let connectedOnce = false;
        let missed = false;
        let catchUpTimer: number | undefined;
        let kickedTimer: number | undefined;
        const catchUp = (): void => {
            if (!missed || !socket.connected) return;
            // Oculta: al volver a verla. Guardando algo: después, para no pisar
            // en pantalla lo que todavía va en camino.
            if (document.hidden) return;
            if (qc.isMutating() > 0) {
                catchUpTimer = window.setTimeout(catchUp, 1500);
                return;
            }
            missed = false;
            invalidator.catchUp();
        };
        const onConnect = (): void => {
            join();
            window.clearTimeout(kickedTimer);
            if (connectedOnce) {
                missed = true;
                window.clearTimeout(catchUpTimer);
                catchUpTimer = window.setTimeout(catchUp, CATCH_UP_MIN_MS + Math.random() * CATCH_UP_SPREAD_MS);
            }
            connectedOnce = true;
        };
        const onDisconnect = (reason: string): void => {
            window.clearTimeout(catchUpTimer);
            presence.disconnect();
            if (reason === 'io server disconnect') {
                kickedTimer = window.setTimeout(() => socket.connect(), KICKED_RETRY_MS * (1 + Math.random()));
            }
        };
        // Volvió a entrar tras cerrarse la sesión: el socket viejo ya no vale.
        const onRenewed = (): void => {
            socket.disconnect();
            socket.connect();
        };
        socket.on('connect', onConnect);
        socket.on('disconnect', onDisconnect);
        window.addEventListener(SESSION_RENEWED, onRenewed);

        const onVisibility = (): void => {
            presence.setHidden(document.hidden);
            if (document.hidden) return;
            invalidator.onVisible();
            catchUp();
        };
        document.addEventListener('visibilitychange', onVisibility);

        // v0.1.286 — los eventos llegan en RÁFAGAS (aplicar una plantilla crea
        // 2-3 listas con sus campos y vistas: un evento por cada cosa) y cada
        // uno re-pedía lo mismo — `GET /lists` ×5 tras crear una lista desde
        // una plantilla. Se juntan los iguales durante 150 ms y se invalida
        // UNA vez por tema/lista.
        const pending = new Map<string, RtInvalidate>();
        let flushTimer: number | null = null;
        const flush = (): void => {
            flushTimer = null;
            const batch = [...pending.values()];
            pending.clear();
            for (const ev of batch) invalidate(ev);
        };
        socket.on(RT_EVENT_INVALIDATE, (raw: unknown) => {
            const parsed = rtInvalidateSchema.safeParse(raw);
            if (!parsed.success) return;
            const ev = parsed.data;
            // v0.1.461 — si en la ráfaga vienen el eco propio y el cambio de una
            // automatización, el aviso juntado no es eco (no se pierde ninguno).
            const key = `${ev.topic}:${ev.listId ?? '*'}`;
            pending.set(key, mergeRtEvents(pending.get(key), ev));
            if (flushTimer === null) flushTimer = window.setTimeout(flush, 150);
        });

        return () => {
            mounted = false;
            presence.disconnect();
            if (flushTimer !== null) window.clearTimeout(flushTimer);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener(SESSION_RENEWED, onRenewed);
            window.clearTimeout(catchUpTimer);
            window.clearTimeout(kickedTimer);
            invalidator.dispose();
            socket.off('connect', onConnect);
            socket.off('disconnect', onDisconnect);
            socket.disconnect();
        };
    }, [tenantId, qc]);
}
