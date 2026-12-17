import { flowChildLists } from './automation-flow';

/**
 * Topes de tamaño y de ejecución de una automatización (auditoría de
 * seguridad, paquete B). Sin ellos una empresa podía guardar miles de pasos
 * «Llamar a un webhook» y ocupar todos los trabajadores durante horas, o
 * multiplicar el tráfico de salida con un solo disparo.
 *
 * Dos capas:
 *  1. Al GUARDAR (`AUTOMATION_MAX_STEPS`): cuántos pasos puede tener, contando
 *     los de adentro de las ramas (si/sino, «Según el valor de…»), de
 *     «Repetir por cada registro vinculado» y de «Si este paso falla». Una
 *     automatización guardada antes del tope con más pasos SIGUE corriendo
 *     (el tope sólo se mira al guardar acciones nuevas); la acota la capa 2.
 *  2. Al CORRER (`AUTOMATION_RUN_*`): un presupuesto por tramo de ejecución
 *     (una espera larga empieza un tramo nuevo). Al pasarse, la corrida se
 *     detiene como fallida con el motivo en el historial.
 */

/** Pasos que puede tener una automatización (contando los anidados). */
export const AUTOMATION_MAX_STEPS = 100;

/**
 * Pasos que puede EJECUTAR una corrida. Cada vuelta de «Repetir por cada
 * registro vinculado» cuenta sus pasos: el tope deja recorrer los 200
 * vinculados (`FOR_EACH_MAX_ITEMS`) con unos cuatro pasos cada uno.
 */
export const AUTOMATION_RUN_MAX_STEPS = 1000;

/**
 * Llamadas a otro servicio («Llamar a un webhook» y las acciones de las apps
 * conectadas, reintentos incluidos) que puede hacer una corrida. Deja una
 * llamada por cada uno de los 200 vinculados de una repetición, con margen.
 */
export const AUTOMATION_RUN_MAX_HTTP_CALLS = 250;

/** Lo más que puede durar un tramo de ejecución de una corrida. */
export const AUTOMATION_RUN_MAX_MS = 10 * 60 * 1000;

/** Los pasos que llaman a otro servicio por HTTP (cuentan para `AUTOMATION_RUN_MAX_HTTP_CALLS`). */
export const AUTOMATION_HTTP_ACTIONS: readonly string[] = ['call_webhook', 'connector_action'];

/**
 * Cuántos pasos tiene una lista de acciones, contando todos los anidados (a
 * cualquier profundidad). Recorre con una pila propia —sin recursión—, así un
 * cuerpo armado a mano con miles de niveles no tumba el proceso, y deja de
 * contar apenas pasa `stopAfter` (el resultado es entonces `stopAfter + 1`).
 */
export function countAutomationSteps(actions: unknown, stopAfter = Number.POSITIVE_INFINITY): number {
    if (!Array.isArray(actions)) return 0;
    let count = 0;
    const pending: unknown[][] = [actions];
    while (pending.length > 0) {
        const list = pending.pop()!;
        for (const step of list) {
            if (!step || typeof step !== 'object') continue;
            count++;
            if (count > stopAfter) return count;
            for (const child of flowChildLists(step)) pending.push(child.actions);
        }
    }
    return count;
}

/** El motivo (en español) por el que una automatización tiene demasiados pasos, o null. */
export function automationStepsIssue(actions: unknown): string | null {
    const n = countAutomationSteps(actions, AUTOMATION_MAX_STEPS);
    if (n <= AUTOMATION_MAX_STEPS) return null;
    return `La automatización tiene demasiados pasos: el máximo es ${AUTOMATION_MAX_STEPS}, contando los de adentro de las ramas, de las repeticiones y de «Si este paso falla». Divídela en varias automatizaciones.`;
}
