import { describe, expect, it } from 'vitest';
import type { AutomationTestRunResult, AutomationTestStep } from '@imagina-base/shared';

import type { ActionLogEntry, ActionSpec, AutomationRunEntity } from '@/types/automation';
import type { FieldEntity } from '@/types/field';

import { MARK_MAX, marksFromRun, marksFromTest, usedFields, valuesAt } from './marks';

const NOW = Date.parse('2026-12-22T15:00:00Z');

const step = (path: string, action: string, over: Partial<AutomationTestStep> = {}): AutomationTestStep => ({
    path,
    depth: 0,
    action,
    status: 'would_run',
    message: '',
    details: {},
    ...over,
});

const result = (steps: AutomationTestStep[], matches = true): AutomationTestRunResult => ({
    record: { id: 7, title: 'Acme' },
    trigger: { matches, message: '', checks: [], notes: [] },
    steps,
    responses: {},
});

const field = (id: number, slug: string, type = 'text'): FieldEntity => ({ id, slug, label: slug, type, config: {} }) as unknown as FieldEntity;

describe('marksFromTest', () => {
    it('dice en pocas palabras qué haría cada paso, en el orden en que se pasó', () => {
        const out = marksFromTest(
            result([
                step('0', 'send_email', { details: { email: {} } }),
                step('1', 'wait', { details: { resume_at: '2026-12-24T15:00:00Z' } }),
                step('2', 'if_else', { status: 'info', details: { branch: 'then' } }),
                step('2.then.0', 'update_field', { details: { changes: [{ field: 'estado', label: 'Estado', before: 'a', after: 'b' }] } }),
                step('2.then.1', 'notify_in_app', { details: { recipients: ['Laura Gómez'] } }),
                step('3', 'switch', { status: 'info', details: { branch: 'case1', branch_label: 'Cliente especial de toda la vida' } }),
                step('', 'engine', { status: 'info', message: 'Variables que no existen' }),
            ]),
            NOW,
        );
        expect(out.order).toEqual(['trigger', '0', '1', '2', '2.then.0', '2.then.1', '3']);
        expect(out.marks['0']).toEqual({ status: 'ok', text: 'Enviaría el correo' });
        expect(out.marks['1']).toEqual({ status: 'wait', text: 'Esperaría 2 días' });
        expect(out.marks['2']).toEqual({ status: 'ok', text: 'Fue por «Sí»', branch: 'then' });
        expect(out.marks['2.then.0']!.text).toBe('Cambiaría «Estado»');
        expect(out.marks['2.then.1']!.text).toBe('Avisaría a Laura Gómez');
        // Se corta el nombre de la rama, no la frase.
        expect(out.marks['3']!.text).toBe('Fue por «Cliente especial de tod…»');
        expect(out.marks.trigger!.status).toBe('ok');
    });

    it('apagado, condición no cumplida, falla y disparador que no coincide', () => {
        const out = marksFromTest(
            result(
                [
                    step('0', 'send_email', { status: 'skipped', message: 'El paso está apagado.', details: { disabled: true } }),
                    step('1', 'send_email', { status: 'skipped', message: 'Condición de ejecución no cumplida.' }),
                    step('2', 'send_email', { status: 'failed', message: 'El correo no tiene a quién llegar: revisa «Para». Nada se envió.' }),
                    step('3', 'stop_unless', { status: 'skipped', message: 'No se cumple «Estado»' }),
                ],
                false,
            ),
            NOW,
        );
        expect(out.marks.trigger!.status).toBe('bad');
        expect(out.marks['0']).toEqual({ status: 'skip', text: 'Paso apagado' });
        expect(out.marks['1']).toEqual({ status: 'skip', text: 'No cumple la condición' });
        expect(out.marks['2']!.status).toBe('bad');
        expect(out.marks['2']!.text).toMatch(/^Fallaría: El correo no tiene/);
        expect(out.marks['3']!.text).toBe('No se cumple: termina aquí');
    });

    it('la espera: cantidades redondas, hasta cuándo, o seguir en el acto', () => {
        const at = (iso: string): string => marksFromTest(result([step('0', 'wait', { details: { resume_at: iso } })]), NOW).marks['0']!.text;
        // Lo que tardó en volver la prueba no cambia la cantidad.
        expect(at('2026-12-23T14:59:10Z')).toBe('Esperaría 1 día');
        expect(at('2026-12-22T18:00:00Z')).toBe('Esperaría 3 horas');
        expect(at('2026-12-22T15:20:00Z')).toBe('Esperaría 20 minutos');
        expect(at('2026-12-24T21:30:00Z')).toMatch(/^Esperaría hasta el /);
        const now = marksFromTest(result([step('0', 'wait', { details: { resume_at: '2026-12-22T15:00:00Z' } })]), NOW).marks['0'];
        expect(now).toEqual({ status: 'ok', text: 'Seguiría sin esperar' });
    });

    it('ninguna frase pasa de lo que entra en la tarjeta', () => {
        const long = 'Un nombre larguísimo que no entra de ninguna manera en la tarjeta';
        const steps: AutomationTestStep[] = [
            step('0', 'notify_in_app', { details: { recipients: [long] } }),
            step('1', 'create_record', { details: { list: long } }),
            step('2', 'connector_action', { message: `Ventas → ${long} (sin ejecutar).`, details: { request: { url: 'https://x.test' } } }),
            step('3', 'call_webhook', { details: { request: { method: 'POST', url: `https://${long.replace(/\s/g, '-')}.test/a` } } }),
            step('4', 'ask_ai', { status: 'ran', details: { answer: long } }),
            step('5', 'otra_accion', { message: `${long}. Y más.` }),
            step('6', 'wait', { details: { resume_at: '2027-09-28T21:47:00Z' } }),
            step('7', 'send_email', { status: 'failed', message: long }),
            step('8', 'update_field', { details: { changes: [{ field: 'x', label: long, before: 1, after: 2 }] } }),
        ];
        for (const m of Object.values(marksFromTest(result(steps, false), NOW).marks)) {
            expect(m.text.length, m.text).toBeLessThanOrEqual(MARK_MAX);
            expect(m.text).not.toBe('');
        }
    });
});

const log = (path: string, action: string, over: Partial<ActionLogEntry> = {}): ActionLogEntry => ({
    action,
    status: 'success',
    message: '',
    ...over,
    details: { ...(path === '' ? {} : { path }), ...(over.details ?? {}) },
});

const run = (actions_log: ActionLogEntry[], over: Partial<AutomationRunEntity> = {}): AutomationRunEntity => ({
    id: 1,
    automation_id: 1,
    list_id: 1,
    record_id: 7,
    record_title: 'Acme',
    status: 'success',
    trigger_context: null,
    actions_log,
    error: null,
    retries: 0,
    started_at: null,
    finished_at: null,
    created_at: null,
    ...over,
});

const mail: ActionSpec = { type: 'send_email', config: {} };
const FLOW: ActionSpec[] = [
    mail,
    { type: 'wait', config: {} },
    { type: 'if_else', config: { condition: [], then_actions: [mail], else_actions: [{ type: 'update_field', config: {} }] } },
    { type: 'for_each_linked', config: { relation_field_id: 3, actions: [{ type: 'add_comment', config: {} }] } },
];

describe('marksFromRun', () => {
    it('pinta la corrida sobre los pasos, con lo que pasó en pasado', () => {
        const out = marksFromRun(
            run([
                log('0', 'send_email'),
                log('1', 'wait', { message: 'En espera hasta el 24.' }),
                log('1', 'wait', { message: 'Terminó la espera: siguió con los pasos siguientes.' }),
                log('2', 'if_else', { details: { branch: 'else' } }),
                log('2.else.0', 'update_field', { details: { values: { a: 1, b: 2 } } }),
                log('3', 'for_each_linked', {
                    details: { processed: 2, samples: { 8: [log('3.each.0', 'add_comment')], 9: [log('3.each.0', 'add_comment', { status: 'failed', message: 'Sin permiso.' })] } },
                }),
            ]),
            FLOW,
        );
        expect(out?.order).toEqual(['trigger', '0', '1', '2', '2.else.0', '3', '3.each.0']);
        expect(out?.marks.trigger).toEqual({ status: 'ok', text: 'Con «Acme»' });
        expect(out?.marks['0']!.text).toBe('Envió el correo');
        expect(out?.marks['1']).toEqual({ status: 'ok', text: 'Esperó y siguió' });
        expect(out?.marks['2']!.text).toBe('Fue por «No»');
        expect(out?.marks['2.else.0']!.text).toBe('Cambió 2 campos');
        expect(out?.marks['3']!.text).toBe('Repitió con 2 registros');
        expect(out?.marks['3.each.0']).toEqual({ status: 'bad', text: 'Falló: Sin permiso' });
    });

    it('en espera, cancelada y fallas manejadas', () => {
        const waiting = marksFromRun(run([log('0', 'send_email'), log('1', 'wait')], { status: 'waiting', resume_at: '2026-12-24T14:00:00Z' }), FLOW);
        expect(waiting?.marks['1']!.status).toBe('wait');
        expect(waiting?.marks['1']!.text).toMatch(/^Espera hasta el 2[34] dic/);
        // Al cancelar, el motor anota el motivo sin la ruta del paso.
        const cancelled = marksFromRun(run([log('1', 'wait'), log('', 'wait', { status: 'skipped', message: 'Cancelada a mano.' })], { status: 'cancelled' }), FLOW);
        expect(cancelled?.marks['1']).toEqual({ status: 'skip', text: 'Se canceló la espera' });
        const handled = marksFromRun(run([log('0', 'send_email', { status: 'failed', message: 'x', details: { handled: 'continue' } })], { status: 'with_errors' }), FLOW);
        expect(handled?.marks['0']).toEqual({ status: 'bad', text: 'Falló, pero siguió' });
    });

    it('null cuando los pasos ya no son los mismos', () => {
        expect(marksFromRun(run([log('0', 'update_field')]), FLOW)).toBeNull();
        expect(marksFromRun(run([log('7', 'send_email')]), FLOW)).toBeNull();
        expect(marksFromRun(run([log('2.then.4', 'send_email')]), FLOW)).toBeNull();
        // Una rama que ya no existe en «Según el valor de…».
        const sw: ActionSpec[] = [{ type: 'switch', config: { cases: [{ op: 'eq', value: 'a', actions: [] }], default_actions: [] } }];
        expect(marksFromRun(run([log('0', 'switch', { details: { branch: 'case0', branch_label: 'A' } })]), sw)?.marks['0']!.text).toBe('Fue por «A»');
        expect(marksFromRun(run([log('0', 'switch', { details: { branch: 'case2', branch_label: 'C' } })]), sw)).toBeNull();
        // De antes de guardar la ruta de cada paso.
        expect(marksFromRun(run([log('', 'send_email')]), FLOW)).toBeNull();
    });

    it('una corrida que no llegó a los pasos marca el disparador', () => {
        const out = marksFromRun(run([log('', 'webhook_record', { status: 'failed', message: 'No llegó el correo.' })], { status: 'failed', record_id: null, record_title: null }), FLOW);
        expect(out).toEqual({ marks: { trigger: { status: 'bad', text: 'Falló: No llegó el correo' } }, order: ['trigger'] });
    });
});

describe('los datos que usa un paso', () => {
    const fields = [field(1, 'nombre'), field(2, 'email', 'email'), field(3, 'estado', 'select'), field(4, 'dueno', 'user')];

    it('variables, condiciones y campos por id; nunca los de los pasos de adentro', () => {
        const spec: ActionSpec = { type: 'send_email', config: { to: '{{ email }}', body: 'Hola {{nombre|upper}} {{otra.cosa}} {{email}}' }, condition: [{ slug: 'estado', op: 'eq', value: 'x' }] };
        expect(usedFields(spec, fields).map((f) => f.slug)).toEqual(['estado', 'email', 'nombre']);
        expect(usedFields({ type: 'notify_in_app', config: { title: 'Hola', person_field_ids: [4] } }, fields).map((f) => f.slug)).toEqual(['dueno']);
        const branch: ActionSpec = { type: 'if_else', config: { condition: [{ field: 'estado', op: 'eq', value: 'x' }], then_actions: [{ type: 'send_email', config: { to: '{{email}}' } }] } };
        expect(usedFields(branch, fields).map((f) => f.slug)).toEqual(['estado']);
        expect(usedFields({ type: 'switch', config: { source_field_id: 3, cases: [] } }, fields).map((f) => f.slug)).toEqual(['estado']);
    });

    it('con lo que habrían cambiado los pasos de antes, y no lo del vinculado', () => {
        const actions: ActionSpec[] = [
            { type: 'update_field', config: { values: {} } },
            { type: 'for_each_linked', config: { actions: [{ type: 'update_field', config: { target: 'item' } }] } },
            mail,
            { type: 'update_field', config: {} },
        ];
        const change = (after: string) => ({ changes: [{ field: 'estado', label: 'Estado', before: 'a', after }] });
        const r = result([
            step('0', 'update_field', { details: change('b') }),
            step('1.each.0', 'update_field', { details: change('del vinculado') }),
            step('2', 'send_email'),
            step('3', 'update_field', { details: change('c') }),
        ]);
        expect({ ...valuesAt({ estado: 'a', nombre: 'Acme' }, r, '2', actions) }).toEqual({ estado: 'b', nombre: 'Acme' });
    });
});
