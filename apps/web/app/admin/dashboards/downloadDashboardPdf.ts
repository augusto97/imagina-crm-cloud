import { getBootData } from '@/lib/boot';

/**
 * v0.1.480 (ADR-S116, fase 3) — Baja un PDF de la API y lo guarda con el
 * nombre que manda el servidor (`content-disposition`). Lo usan «Descargar
 * PDF» del tablero (con sesión) y el del enlace público (sin sesión).
 */
export async function downloadPdfFrom(url: string, headers: Record<string, string>, fallbackName: string): Promise<void> {
    const res = await fetch(url, { method: 'GET', headers, credentials: 'include' });
    if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') ?? '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
    const plain = /filename="?([^";]+)"?/i.exec(cd)?.[1];
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = star ? decodeURIComponent(star) : plain ?? fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(href);
}

/** La consulta del PDF: el período, la comparación y los filtros que se ven en pantalla. */
export function dashboardPdfQuery(scope: { period: string; compare: string; filters: unknown[] }): string {
    const qs = new URLSearchParams();
    if (scope.period) qs.set('period', scope.period);
    if (scope.compare) qs.set('compare', scope.compare);
    if (scope.filters.length > 0) qs.set('filters', JSON.stringify(scope.filters));
    const s = qs.toString();
    return s ? `?${s}` : '';
}

/**
 * v0.1.492 (ADR-S118) — «Descargar Excel» del tablero: una hoja por gráfico,
 * con lo que se ve en pantalla (lo traían los informes, ya retirados).
 */
export async function downloadDashboardXlsx(id: number, scope: { period: string; compare: string; filters: unknown[] }): Promise<void> {
    const boot = getBootData();
    const headers: Record<string, string> = {};
    if (boot.tenantId !== null) headers['X-Tenant-Id'] = String(boot.tenantId);
    await downloadPdfFrom(`${boot.restRoot.replace(/\/$/, '')}/dashboards/${id}/xlsx${dashboardPdfQuery(scope)}`, headers, 'tablero.xlsx');
}

/** «Descargar PDF» del tablero, con la sesión y la empresa de quien mira. */
export async function downloadDashboardPdf(id: number, scope: { period: string; compare: string; filters: unknown[] }): Promise<void> {
    const boot = getBootData();
    const headers: Record<string, string> = {};
    if (boot.tenantId !== null) headers['X-Tenant-Id'] = String(boot.tenantId);
    await downloadPdfFrom(`${boot.restRoot.replace(/\/$/, '')}/dashboards/${id}/pdf${dashboardPdfQuery(scope)}`, headers, 'tablero.pdf');
}
