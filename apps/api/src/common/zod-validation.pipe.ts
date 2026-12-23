import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { installZodEs, zodErrorMap, zodErrorSummary } from '@imagina-base/shared';
import type { ZodTypeAny } from 'zod';

// v0.1.525 — los errores que ningún esquema escribió salen en español.
installZodEs();

/**
 * Valida el body con el MISMO schema Zod que tipa al frontend (regla de oro
 * nº 2). Los errores salen con el shape del contrato:
 * `{ code, message, data: { status, errors } }` (CONTRACT.md §1).
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform {
    constructor(private readonly schema: ZodTypeAny) {}

    transform(value: unknown): unknown {
        const result = this.schema.safeParse(value);
        if (!result.success) {
            throw new BadRequestException({
                code: 'validation_failed',
                message: zodErrorSummary(result.error),
                data: { status: 400, errors: zodErrorMap(result.error) },
            });
        }
        return result.data;
    }
}
