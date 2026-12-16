import { Suspense, type ComponentProps } from 'react';

import type { RecordSignaturesPanel as SignaturesPanel } from '@/admin/signatures/RecordSignaturesPanel';
import type { RecordPaymentsPanel as PaymentsPanel } from '@/cloud/components/payments/RecordPaymentsPanel';
import type { RecordSubscriptionPanel as SubscriptionPanel } from '@/cloud/components/subscriptions/RecordSubscriptionPanel';
import { lazyWithReload } from '@/lib/lazyWithReload';

/**
 * v0.1.510 — Cobros, suscripción y firmas de la ficha, cargados a pedido. La
 * ficha va en la carga inicial (se abre desde cualquier pantalla) y estos
 * paneles —con los logos de cada pasarela— sólo hacen falta con un registro
 * abierto: fuera de la carga inicial ahorran ~25 KB para todos. Se dibujan
 * debajo de los campos, así que llegar un instante después no se nota.
 */
const Payments = lazyWithReload(() => import('@/cloud/components/payments/RecordPaymentsPanel').then((m) => ({ default: m.RecordPaymentsPanel })));
const Subscription = lazyWithReload(() =>
    import('@/cloud/components/subscriptions/RecordSubscriptionPanel').then((m) => ({ default: m.RecordSubscriptionPanel })),
);
const Signatures = lazyWithReload(() => import('@/admin/signatures/RecordSignaturesPanel').then((m) => ({ default: m.RecordSignaturesPanel })));

export function RecordPaymentsPanel(props: ComponentProps<typeof PaymentsPanel>): JSX.Element {
    return (
        <Suspense fallback={null}>
            <Payments {...props} />
        </Suspense>
    );
}

export function RecordSubscriptionPanel(props: ComponentProps<typeof SubscriptionPanel>): JSX.Element {
    return (
        <Suspense fallback={null}>
            <Subscription {...props} />
        </Suspense>
    );
}

export function RecordSignaturesPanel(props: ComponentProps<typeof SignaturesPanel>): JSX.Element {
    return (
        <Suspense fallback={null}>
            <Signatures {...props} />
        </Suspense>
    );
}
