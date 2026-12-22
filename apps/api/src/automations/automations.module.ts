import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FieldsRepository } from '../fields/fields.repository';
import { ListsModule } from '../lists/lists.module';
import { RecordsRepository } from '../records/records.repository';
import { RelationsRepository } from '../records/relations.repository';
import { RecurrencesModule } from '../recurrences/recurrences.module';
import { AutomationBulkRunner } from './automation-bulk-runner.service';
import { AutomationDispatcher } from './automation-dispatcher.service';
import { AutomationEngine } from './automation-engine.service';
import { AutomationScheduler } from './automation-scheduler.service';
import { AutomationWaitsService } from './automation-waits.service';
import { AutomationHooksController } from './automation-hooks.controller';
import { AutomationsCatalogController } from './automations-catalog.controller';
import { AutomationsController } from './automations.controller';
import { AutomationsQueueBootstrap } from './automations-queue';
import { AutomationActivityService } from './automation-activity.service';
import { AutomationOverviewService } from './automation-overview.service';
import { AutomationsRepository } from './automations.repository';
import { AutomationsService } from './automations.service';
import { ConnectionSwapController } from './connection-swap.controller';
import { ConnectionSwapService } from './connection-swap.service';

/**
 * @Global para que RecordsService pueda inyectar el AutomationDispatcher sin
 * dependencia circular de módulos (records → automations → records repo).
 */
@Global()
@Module({
    // RecurrencesModule: el worker de la cola procesa el tick global de
    // recurrencias (job 'recurrences-tick'). Sin ciclo: recurrences NO importa
    // automations (el dispatcher le llega porque este módulo es @Global).
    imports: [AuthModule, ListsModule, RecurrencesModule],
    controllers: [AutomationsController, AutomationsCatalogController, AutomationHooksController, ConnectionSwapController],
    providers: [
        AutomationsService,
        AutomationOverviewService,
        AutomationActivityService,
        // v0.1.400 — «Reemplazar en automatizaciones» (otra conexión o las llamadas directas a WAS).
        ConnectionSwapService,
        AutomationsRepository,
        AutomationDispatcher,
        AutomationScheduler,
        AutomationEngine,
        AutomationBulkRunner,
        AutomationWaitsService,
        AutomationsQueueBootstrap,
        FieldsRepository,
        RecordsRepository,
        RelationsRepository,
    ],
    // AutomationScheduler: la papelera re-registra los horarios al restaurar.
    exports: [AutomationsService, AutomationDispatcher, AutomationScheduler],
})
export class AutomationsModule {}
