import type { AutomationConfigIssue } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';

import { TRIGGER_KEY } from './layout';

/**
 * v0.1.522 — De la ruta de un faltante (`actions.2.config.then_actions.0.config.to`)
 * a la ruta del paso en el lienzo (`2.then.0`): lo que falta se marca EN el paso.
 */
export function issueStepKey(path: string): string {
    if (!path.startsWith('actions.')) return TRIGGER_KEY;
    const out: string[] = [];
    const parts = path.split('.');
    for (let i = 0; i < parts.length; i++) {
        const next = parts[i + 1];
        const isIndex = next !== undefined && /^\d+$/.test(next);
        const p = parts[i]!;
        if (p === 'cases' && isIndex && parts[i + 2] === 'actions' && /^\d+$/.test(parts[i + 3] ?? '')) {
            out.push(`case${next}`, parts[i + 3]!);
            i += 3;
        } else if (isIndex && (p === 'actions' || p === 'then_actions' || p === 'else_actions' || p === 'default_actions')) {
            if (out.length > 0) out.push(p === 'then_actions' ? 'then' : p === 'else_actions' ? 'else' : p === 'default_actions' ? 'default' : parts[i - 1] === 'on_error' ? 'fail' : 'each');
            out.push(next);
            i += 1;
        }
    }
    return out.length > 0 ? out.join('.') : TRIGGER_KEY;
}

/** Lo que le falta a cada paso, por su ruta. */
export function issuesByStep(issues: AutomationConfigIssue[]): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const i of issues) (out[issueStepKey(i.path)] ??= []).push(i.message);
    return out;
}

/** Un faltante con su ubicación legible: «Paso 2: …», «Paso 1 › rama «Sí», paso 1: …». */
export function describeIssue(issue: AutomationConfigIssue): string {
    const parts: string[] = [];
    // v0.1.460 — también las ramas de «Según el valor de…» (`config.cases.N.actions`,
    // `config.default_actions`) y los pasos de «Si falla» (`on_error.actions`).
    const re = /(?:^|\.)(config\.|on_error\.|config\.cases\.(\d+)\.)?(actions|then_actions|else_actions|default_actions)\.(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(issue.path)) !== null) {
        const n = Number(m[4]) + 1;
        if (m[2] !== undefined) parts.push(sprintf(__('camino %1$d, paso %2$d'), Number(m[2]) + 1, n));
        else if (m[1] === 'on_error.') parts.push(sprintf(__('si falla, paso %d'), n));
        else if (m[3] === 'default_actions') parts.push(sprintf(__('«En otro caso», paso %d'), n));
        else if (m[3] === 'actions') parts.push(m[1] ? sprintf(__('repetición, paso %d'), n) : sprintf(__('Paso %d'), n));
        else parts.push(sprintf(m[3] === 'then_actions' ? __('camino «Sí», paso %d') : __('camino «No», paso %d'), n));
    }
    if (parts.length === 0 && issue.path.startsWith('trigger_config')) parts.push(__('Inicio'));
    return parts.length > 0 ? `${parts.join(' › ')}: ${issue.message}` : issue.message;
}
