import { Module } from '@nestjs/common';
import { AutomationsModule } from '../../automations/automations.module';
import { DashboardsModule } from '../../dashboards/dashboards.module';
import { RecordsModule } from '../../records/records.module';
import { PresenceAccessService } from './presence-access.service';
import { PresenceGateway } from './presence.gateway';
import { PresenceService } from './presence.service';

/**
 * ADR-S128 — Quién más tiene abierto el mismo registro, tablero o
 * automatización. Módulo aparte de `RealtimeModule` (que es global y lo usan
 * los de dominio) para poder pedirles a ellos los permisos sin ciclos.
 */
@Module({
    imports: [AutomationsModule, DashboardsModule, RecordsModule],
    providers: [PresenceAccessService, PresenceService, PresenceGateway],
})
export class PresenceModule {}
