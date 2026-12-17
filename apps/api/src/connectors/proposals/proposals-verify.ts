import { proposalTemplateOptions } from '@imagina-base/shared';
import { safeWebhookFetch } from '../../common/safe-fetch';
import type { IntegrationCreds, VerifyOutcome } from '../integration-calls';
import { discoverWpSite, wpSiteProblem, wpWhoAmI, type WpSite } from '../wordpress/wp-verify';
import { checkProposalsResponse, proposalsTemplatesRequest } from './proposals-api';

/**
 * v0.1.512 (ADR-S120) — «Probar conexión» de Imagina Proposals: el sitio
 * responde, la contraseña de aplicación sirve, el plugin está activo y el
 * usuario puede ver las plantillas (lo mínimo para crear una propuesta).
 */
export async function verifyProposals(creds: IntegrationCreds): Promise<VerifyOutcome> {
    const out: VerifyOutcome = { ok: false, label: null, error: null, warning: null, options: {} };
    const login = (creds.fields.user_login ?? '').trim();
    if (login === '') return { ...out, error: 'Falta el usuario de WordPress.' };
    let site: WpSite;
    try {
        site = await discoverWpSite(creds.fields.site_url ?? '');
    } catch (err) {
        return { ...out, error: err instanceof Error ? err.message : String(err) };
    }
    const problem = wpSiteProblem(site);
    if (problem) return { ...out, error: problem };
    if (site.index.namespaces.length > 0 && !site.index.namespaces.includes('imagina-proposals/v1')) {
        return { ...out, error: 'Ese sitio no tiene Imagina Proposals activo. Instala y activa el plugin, y vuelve a probar.' };
    }
    const who = await wpWhoAmI(site, login, creds.secret);
    if ('error' in who) return { ...out, error: who.error };
    const fields = { site_url: site.base, user_login: who.user.login || login, api_style: site.style };
    const req = proposalsTemplatesRequest({ ...creds, fields: { ...creds.fields, ...fields } });
    let templates = 0;
    try {
        const res = await safeWebhookFetch(req.url, { method: 'GET', headers: req.headers, captureBody: true, maxCaptureBytes: 2 * 1024 * 1024, timeoutMs: 12_000 });
        const said = checkProposalsResponse(res.status, res.body ?? '', 'templates');
        if (said) return { ...out, error: said };
        templates = proposalTemplateOptions(res.body ?? '').length;
    } catch (err) {
        return { ...out, error: `No pudimos leer las plantillas de Imagina Proposals (${err instanceof Error ? err.message : String(err)}).` };
    }
    return {
        ok: true,
        label: site.index.name ?? new URL(site.base).host,
        error: null,
        warning: templates === 0 ? 'Conectado, pero el usuario no ve ninguna plantilla: crea una en Imagina Proposals antes de usar «Crear una propuesta».' : null,
        options: {},
        fields,
    };
}
