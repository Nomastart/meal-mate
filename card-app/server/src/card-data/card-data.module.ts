import { Module } from '@nestjs/common';
import { CardDataController } from './card-data.controller';
import { CardDataService } from './card-data.service';
import { CommonModule } from '../common/common.module';

@Module({
  imports: [CommonModule],
  controllers: [CardDataController],
  providers: [CardDataService],
  exports: [CardDataService],
})
export class CardDataModule {}
