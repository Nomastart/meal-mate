import { Module } from '@nestjs/common';
import { VideoSearchService } from './video-search.service';

@Module({
  providers: [VideoSearchService],
  exports: [VideoSearchService],
})
export class CommonModule {}
