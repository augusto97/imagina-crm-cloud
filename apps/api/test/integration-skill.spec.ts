import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    AUTOMATION_MAX_STEPS,
    AUTOMATION_RUN_MAX_HTTP_CALLS,
    AUTOMATION_RUN_MAX_MS,
    AUTOMATION_RUN_MAX_STEPS,
    INTEGRATION_KEYS,
    MAX_BATCH_CREATE_ITEMS,
    MAX_BATCH_UPDATE_ITEMS,
    MAX_RECORDS_LIMIT,
    MAX_WEBHOOK_SUBSCRIPTIONS,
    WEBHOOK_DISABLE_AFTER_FAILURES,
    WEBHOOK_EVENTS,
    WEBHOOK_RETRY_DELAYS_S,
} from '@imagina-base/shared';
import { describe, expect, it } from 'vitest';
import { API_TOKEN_ROUTES, apiTokenLimits } from '../src/auth/api-token';
import { loadEnv } from '../src/config/env';
import { PER_TENANT_CLAIM, PER_TENANT_IN_FLIGHT, signWebhookBody } from '../src/event-webhooks/event-webhooks.service';

/**
 * La skill de integraciones (`.claude/skills/imagina-base-integraciones/`) es
 * la guía que se usa para conectar Imagina Base con otras apps. Si una vía de
 * integración cambia y la skill no, la próxima integración se arma con datos
 * viejos. Este spec falla cuando se abre una ruta al token, se suma un evento o
 * una clave del catálogo, cambian los límites o la firma, y la skill no lo dice.
 */
const SKILL = join(__dirname, '../../../.claude/skills/imagina-base-integraciones');
const read = (rel: string): string => readFileSync(join(SKILL, rel), 'utf8');

/** `/api/v1/lists/:list/records/:id` → `/lists/{list}/records/{id}` (como en la tabla). */
function docPath(route: string): string {
    return route
        .replace(/^\/api\/v1/, '')
        .replace(':idOrSlug', '{list}')
        .replace(/:(\w+)/g, '{$1}');
}

describe('skill de integraciones al día con el código', () => {
    it('cada archivo que nombra SKILL.md existe', () => {
        const skill = read('SKILL.md');
        const named = [...skill.matchAll(/`((?:references|scripts)\/[\w.-]+)`/g)].map((m) => m[1]!);
        expect(named.length).toBeGreaterThan(5);
        for (const rel of named) expect(existsSync(join(SKILL, rel)), rel).toBe(true);
    });

    it('cada ruta abierta al token está en la tabla de api-rest.md, con sus métodos', () => {
        const lines = read('references/api-rest.md').split('\n');
        for (const r of API_TOKEN_ROUTES) {
            const path = docPath(r.route);
            const row = lines.find((l) => l.startsWith('|') && l.includes(`\`${path}\``));
            expect(row, `falta ${path} en references/api-rest.md §2`).toBeDefined();
            for (const m of r.methods.filter((x) => x !== 'HEAD')) {
                expect(row, `${path}: falta el método ${m}`).toContain(m);
            }
        }
    });

    it('cada evento de los webhooks está documentado', () => {
        const doc = read('references/webhooks-eventos.md');
        for (const e of WEBHOOK_EVENTS) expect(doc, `falta el evento ${e}`).toContain(`\`${e}\``);
    });

    it('cada clave del catálogo de integraciones está documentada', () => {
        const doc = read('references/automatizaciones.md');
        for (const k of INTEGRATION_KEYS) expect(doc, `falta la integración ${k}`).toContain(`\`${k}\``);
    });

    it('el ejemplo de firma coincide con la que manda el código', () => {
        const doc = read('references/webhooks-eventos.md');
        const sig = signWebhookBody('whsec_ejemplo', 1767225600, '{"id":"evt_1","event":"record.created"}');
        const v1 = sig.split('v1=')[1]!;
        expect(doc).toContain(v1);
    });

    it('los límites que cita la skill son los del código', () => {
        const api = read('references/api-rest.md');
        const hooks = read('references/webhooks-eventos.md');
        const miles = (n: number): string => n.toLocaleString('es-CO');
        const { perToken, perTenant } = apiTokenLimits({});
        expect(api).toContain(`${miles(perToken)} pedidos/min por token y ${miles(perTenant)}/min por empresa`);
        expect(api).toContain(`hasta ${MAX_RECORDS_LIMIT}`);
        expect(MAX_BATCH_CREATE_ITEMS).toBe(MAX_BATCH_UPDATE_ITEMS);
        expect(api).toContain(`hasta ${MAX_BATCH_CREATE_ITEMS} por pedido`);
        expect(hooks).toContain(`${MAX_WEBHOOK_SUBSCRIPTIONS} suscripciones por empresa`);
        expect(hooks).toContain(`${WEBHOOK_DISABLE_AFTER_FAILURES} fallas seguidas`);
        const human = WEBHOOK_RETRY_DELAYS_S.map((s) => (s < 3600 ? `${s / 60} min` : `${s / 3600} h`));
        const retryLine = hooks.split('\n').find((l) => l.includes('Se reintenta')) ?? '';
        const following = hooks.slice(hooks.indexOf(retryLine), hooks.indexOf(retryLine) + 200);
        for (const h of human) expect(following, `reintento a ${h}`).toContain(h);
    });

    it('los topes de seguridad de las automatizaciones y de los webhooks son los del código', () => {
        const autos = read('references/automatizaciones.md');
        const hooks = read('references/webhooks-eventos.md');
        const miles = (n: number): string => n.toLocaleString('es-CO');
        expect(autos).toContain(`hasta **${AUTOMATION_MAX_STEPS} pasos**`);
        expect(autos).toContain(`**${miles(AUTOMATION_RUN_MAX_STEPS)} pasos`);
        expect(autos).toContain(`**${AUTOMATION_RUN_MAX_HTTP_CALLS} llamadas**`);
        expect(autos).toContain(`**${AUTOMATION_RUN_MAX_MS / 60_000} minutos**`);
        expect(autos).toContain(`**${loadEnv({}).AUTOMATIONS_TENANT_CONCURRENCY} tareas de una misma empresa`);
        expect(hooks).toContain(`a lo sumo ${PER_TENANT_CLAIM} avisos vencidos`);
        expect(hooks).toContain(`más de ${PER_TENANT_IN_FLIGHT} de una misma empresa`);
    });
});
