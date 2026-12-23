import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ExportModule } from '../export/export.module';
import { FilesModule } from '../files/files.module';
import { ImportModule } from '../import/import.module';
import { ListsModule } from '../lists/lists.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecordsModule } from '../records/records.module';
import { BackgroundJobsController } from './background-jobs.controller';
import { BackgroundJobsQueue } from './background-jobs.queue';
import { BackgroundJobsRunner } from './background-jobs.runner';
import { BackgroundJobsService } from './background-jobs.service';
import { JobHandlers } from './job-handlers';

/** v0.1.526 (ADR-S128) — Importar, editar en bloque y exportar sin dejar la ventana abierta. */
@Module({
    imports: [AuthModule, ListsModule, RecordsModule, ImportModule, ExportModule, FilesModule, NotificationsModule],
    controllers: [BackgroundJobsController],
    providers: [BackgroundJobsService, BackgroundJobsQueue, BackgroundJobsRunner, JobHandlers],
})
export class BackgroundJobsModule {}
