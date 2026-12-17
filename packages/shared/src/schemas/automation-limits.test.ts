import { describe, expect, it } from 'vitest';
import { automationTestRunInputSchema, createAutomationSchema, updateAutomationSchema } from './automation';
import { AUTOMATION_MAX_STEPS, automationStepsIssue, countAutomationSteps } from './automation-limits';
import { createFieldSchema, fieldSchema, updateFieldSchema } from './field';
import { fieldSlugSchema, isUsableNewFieldSlug, JS_RESERVED_SLUGS, newFieldSlugSchema, safeNewFieldSlug, slugify } from './slug';

const hook = (n = 0) => ({ type: 'call_webhook', config: { url: `https://ejemplo.com/${n}` } });
const many = (n: number) => Array.from({ length: n }, (_, i) => hook(i));

describe('Seguridad (paquete B) — tope de pasos de una automatización', () => {
    it('cuenta los pasos anidados en todas las ramas', () => {
        const actions = [
            hook(),
            { type: 'if_else', config: { then_actions: [hook(), hook()], else_actions: [hook()] } },
            { type: 'switch', config: { cases: [{ actions: [hook()] }, { actions: [hook(), hook()] }], default_actions: [hook()] } },
            { type: 'for_each_linked', config: { relation_field_id: 1, actions: [hook(), { type: 'if_else', config: { then_actions: [hook()] } }] } },
            { ...hook(), on_error: { mode: 'steps', actions: [hook(), hook()] } },
        ];
        // 5 de primer nivel + 3 (si/sino) + 4 (según) + 3 (repetir, con su si/sino) + 2 (si falla)
        expect(countAutomationSteps(actions)).toBe(17);
    });

    it('deja de contar al pasar el tope y no se rompe con anidados muy profundos', () => {
        expect(countAutomationSteps(many(5000), 100)).toBe(101);
        let deep: Record<string, unknown> = hook();
        for (let i = 0; i < 20_000; i++) deep = { type: 'if_else', config: { then_actions: [deep] } };
        expect(countAutomationSteps([deep], AUTOMATION_MAX_STEPS)).toBe(AUTOMATION_MAX_STEPS + 1);
    });

    it('rechaza al guardar más de 100 pasos, también escondidos en ramas', () => {
        expect(automationStepsIssue(many(AUTOMATION_MAX_STEPS))).toBeNull();
        expect(automationStepsIssue(many(AUTOMATION_MAX_STEPS + 1))).toMatch(/demasiados pasos/);
        const hidden = [{ type: 'if_else', config: { then_actions: many(60), else_actions: many(60) } }];
        const created = createAutomationSchema.safeParse({ name: 'Muchas', trigger_type: 'record_created', actions: hidden });
        expect(created.success).toBe(false);
        expect(created.error?.issues[0]?.message).toMatch(/máximo es 100/);
        expect(updateAutomationSchema.safeParse({ actions: many(101) }).success).toBe(false);
        expect(automationTestRunInputSchema.safeParse({ trigger_type: 'record_created', actions: hidden }).success).toBe(false);
    });

    it('una automatización vieja con más pasos se puede pausar o renombrar (no se tocan sus acciones)', () => {
        expect(updateAutomationSchema.safeParse({ is_active: false }).success).toBe(true);
        expect(updateAutomationSchema.safeParse({ name: 'Otro nombre' }).success).toBe(true);
        expect(createAutomationSchema.safeParse({ name: 'Normal', trigger_type: 'record_created', actions: many(10) }).success).toBe(true);
    });
});

describe('Seguridad (paquete B) — slugs con nombres de JavaScript', () => {
    it('un campo nuevo no puede llamarse constructor / prototype', () => {
        for (const s of ['constructor', 'prototype']) {
            expect(newFieldSlugSchema.safeParse(s).success).toBe(false);
            expect(isUsableNewFieldSlug(s)).toBe(false);
            expect(createFieldSchema.safeParse({ label: 'X', type: 'text', slug: s }).success).toBe(false);
        }
        expect(JS_RESERVED_SLUGS).toContain('__proto__');
        expect(isUsableNewFieldSlug('__proto__')).toBe(false);
        expect(isUsableNewFieldSlug('cliente')).toBe(true);
    });

    it('un campo que YA se llama así sigue leyéndose y editándose', () => {
        expect(fieldSlugSchema.safeParse('constructor').success).toBe(true);
        const field = { id: 1, list_id: 1, slug: 'constructor', label: 'Constructor', type: 'text', created_at: '2026-01-01T00:00:00.000Z' };
        expect(fieldSchema.safeParse(field).success).toBe(true);
        // El editor manda el slug sin cambiar en cada edición.
        expect(updateFieldSchema.safeParse({ label: 'Constructora', slug: 'constructor' }).success).toBe(true);
    });

    it('el generador propone otro slug para «Constructor»', () => {
        expect(safeNewFieldSlug(slugify('Constructor'))).toBe('campo_constructor');
        expect(safeNewFieldSlug(slugify('Prototype'))).toBe('campo_prototype');
        expect(safeNewFieldSlug(slugify('Order'))).toBe('campo_order');
        expect(safeNewFieldSlug(slugify('Cliente'))).toBe('cliente');
    });
});
