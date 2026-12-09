import { Module } from '@nestjs/common';
import { VideoSearchService } from './video-search.service';
import { TextCensorService } from './text-censor.service';

@Module({
  providers: [VideoSearchService, TextCensorService],
  exports: [VideoSearchService, TextCensorService],
})
export class CommonModule {}
