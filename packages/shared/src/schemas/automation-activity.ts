/**
 * v0.1.522 — «Actividad» del editor de automatizaciones: por dónde pasaron las
 * corridas de los últimos días, paso por paso, para pintarlo sobre el lienzo.
 * Sólo cuenta las corridas desde que el flujo tiene la forma actual: con otros
 * pasos en otros lugares los números engañarían (ver `flowShape`).
 */
export const AUTOMATION_ACTIVITY_DAYS = 30;
/** Las corridas más nuevas que se cuentan (el tope de una automatización muy activa). */
export const AUTOMATION_ACTIVITY_MAX_RUNS = 5000;

export interface AutomationActivityStep {
    /** Corridas que llegaron al paso. */
    runs: number;
    /** De ésas, las que lo hicieron. */
    ok: number;
    failed: number;
    /** Llegaron pero no se hizo (no cumplían su condición, o estaba apagado). */
    skipped: number;
    /** Las que están esperando AHORA en este paso. */
    waiting: number;
}

export interface AutomationActivity {
    days: number;
    /** Desde cuándo se cuenta (la forma actual del flujo, o los últimos 30 días). */
    since: string;
    /** La forma del flujo a la que corresponden los números. */
    shape: string;
    /** Corridas contadas y si se llegó al tope. */
    runs: number;
    failed: number;
    waiting: number;
    truncated: boolean;
    /** Por la ruta del paso (`2.then.0`). */
    steps: Record<string, AutomationActivityStep>;
    /** Cuántas corridas tomó cada rama, por `ruta.rama` (`2.then`, `3.case1`). */
    branches: Record<string, number>;
}
