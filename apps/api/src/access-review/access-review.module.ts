import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ExportModule } from '../export/export.module';
import { FieldsModule } from '../fields/fields.module';
import { ListsModule } from '../lists/lists.module';
import { AccessGuestsService } from './access-guests.service';
import { AccessOutsideService } from './access-outside.service';
import { AccessReportService } from './access-report.service';
import { AccessReviewController } from './access-review.controller';
import { AccessReviewService } from './access-review.service';

/** Revisión de accesos: quién ve y hace qué, y qué está abierto hacia afuera. */
@Module({
    imports: [AuthModule, ExportModule, FieldsModule, ListsModule],
    controllers: [AccessReviewController],
    providers: [AccessReviewService, AccessGuestsService, AccessOutsideService, AccessReportService],
})
export class AccessReviewModule {}
