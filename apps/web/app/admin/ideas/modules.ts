import type { CompanyModule } from '@imagina-base/shared';

import type { IdeaDef } from './types';

/**
 * v0.1.529 (ADR-S134) — De qué módulos de la empresa necesita cada idea: con
 * uno apagado en Ajustes → Módulos, la idea no se ofrece. Sale de lo que la
 * idea ARMA (no de su categoría: «Tienda» también habla de WooCommerce, que no
 * es la tienda de la app).
 */
const GO: ReadonlyArray<[RegExp, CompanyModule]> = [
    [/^\/agents/, 'agents'],
    [/^\/dashboards/, 'dashboards'],
    [/^list:formularios/, 'forms'],
    [/^list:agenda/, 'booking'],
    [/^list:tienda/, 'shop'],
    [/^list:aprobaciones/, 'approvals'],
    [/^list:documentos/, 'documents'],
    [/^list:(correo|sla)/, 'helpdesk'],
    [/^list:compartir/, 'portal'],
    [/^\/settings\?s=widgets/, 'widgets'],
    [/^\/settings\?s=asistente/, 'ai'],
];

export function ideaModules(idea: Pick<IdeaDef, 'plan'>): CompanyModule[] {
    const { plan } = idea;
    if (plan.kind === 'dashboard') return ['dashboards'];
    if (plan.kind === 'go') return GO.filter(([re]) => re.test(plan.to)).map(([, m]) => m);
    if (plan.kind === 'list') return plan.template === 'sys:soporte-tickets' ? ['helpdesk'] : [];
    const out = new Set<CompanyModule>(['automations']);
    if (plan.questions.some((q) => q.kind === 'document')) out.add('documents');
    for (const a of plan.automations) {
        for (const step of a.actions) {
            if (step.type === 'request_signature') out.add('signatures');
            if (step.type === 'request_approval') out.add('approvals');
            if (step.type === 'ask_agent') out.add('agents');
            if (step.type === 'ask_ai') out.add('ai');
        }
    }
    return [...out];
}

/** Las ideas que le sirven a esta empresa. */
export function visibleIdeas(ideas: readonly IdeaDef[], moduleOff: (m: CompanyModule) => boolean): IdeaDef[] {
    return ideas.filter((i) => !ideaModules(i).some(moduleOff));
}
