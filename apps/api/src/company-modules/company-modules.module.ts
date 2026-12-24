import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CompanyModulesController } from './company-modules.controller';
import { CompanyModulesService } from './company-modules.service';

/** v0.1.529 (ADR-S134) — Qué módulos usa la empresa (Ajustes → Módulos). */
@Module({
    imports: [AuthModule],
    controllers: [CompanyModulesController],
    providers: [CompanyModulesService],
    exports: [CompanyModulesService],
})
export class CompanyModulesModule {}
