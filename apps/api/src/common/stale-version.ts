import { ConflictException } from '@nestjs/common';

/**
 * v0.1.525 — Dos personas en lo mismo: el segundo guardado no pisa al primero
 * sin que nadie se entere. `expected` es el `updated_at` que veía quien guarda
 * (sin él, se guarda como siempre).
 */
export function assertFreshVersion(expected: string | undefined, current: Date): void {
    if (expected === undefined || new Date(expected).getTime() === current.getTime()) return;
    throw new ConflictException({
        code: 'stale_version',
        message: 'Otra persona guardó cambios mientras lo editabas.',
        data: { status: 409, updated_at: current.toISOString() },
    });
}
