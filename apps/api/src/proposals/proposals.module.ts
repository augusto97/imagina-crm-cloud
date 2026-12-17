import { Module } from '@nestjs/common';
import { ProposalsHooksController } from './proposals-hooks.controller';
import { ProposalsHooksService } from './proposals-hooks.service';

/**
 * v0.1.513 (ADR-S120, fase 2) — Proposals: los avisos de vuelta. Los
 * conectores y el despachador de automatizaciones son globales.
 */
@Module({
    controllers: [ProposalsHooksController],
    providers: [ProposalsHooksService],
    exports: [ProposalsHooksService],
})
export class ProposalsModule {}
