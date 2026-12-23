import type { BackgroundJobKind, CreateBackgroundJobInput } from '@imagina-base/shared';
import type { Tx } from '../db/client';
import type { Actor } from '../records/records.service';

export type JobInput<K extends BackgroundJobKind = BackgroundJobKind> = Extract<CreateBackgroundJobInput, { kind: K }>;

/** Lo que se guarda en cada paso. */
export interface JobProgress {
    state: Record<string, unknown>;
    done: number;
    total: number;
    editId?: number | null;
}

/** El archivo que deja un trabajo: en memoria (una planilla chica) o ya guardado en el almacenamiento. */
export type JobOutputFile =
    | { name: string; mime: string; rows: number | null; bytes: Buffer }
    | { name: string; mime: string; rows: number | null; key: string; size: number };

export interface JobFinish {
    /** Una línea para el aviso: «4.180 registros importados · 20 por corregir». */
    summary: string;
    result: Record<string, unknown> | null;
    file?: JobOutputFile | null;
}

export interface JobStep {
    tenantId: number;
    jobId: number;
    /** Con el acceso VIGENTE de quien lo pidió (se relee en cada turno). */
    actor: Actor;
    input: JobInput;
    state: Record<string, unknown>;
    done: number;
    total: number;
    /** El proceso anterior se cortó a mitad de un paso: esa tanda pudo quedar a medias. */
    interrupted: boolean;
    /** Lo que el manejador guarda entre pasos del mismo turno (un archivo ya leído). */
    memo: { value?: unknown };
    /** Guarda el avance DENTRO de una transacción del manejador. Lanza si el trabajo ya es de otro proceso. */
    saveWithin: (tx: Tx, progress: JobProgress) => Promise<void>;
    /**
     * Avance de un paso largo (una exportación). Renueva el turno; lanza
     * `JobStopped` si la persona lo detuvo o el servidor se apaga.
     */
    pulse: (done: number, total: number) => Promise<void>;
}

export interface JobHandler {
    /** Un paso corto (segundos). `finish` = era el último. */
    step(ctx: JobStep): Promise<{ progress: JobProgress; saved?: boolean; finish?: JobFinish }>;
    /** Lo detuvo la persona: qué alcanzó a hacer. */
    stop(ctx: JobStep): Promise<JobFinish>;
}

/** El trabajo se corta aquí: lo detuvo la persona (`cancel`), lo tomó otro proceso (`lost`) o el servidor se apaga (`shutdown`). */
export class JobStopped extends Error {
    constructor(readonly reason: 'cancel' | 'lost' | 'shutdown') {
        super(`job_${reason}`);
        this.name = 'JobStopped';
    }
}
