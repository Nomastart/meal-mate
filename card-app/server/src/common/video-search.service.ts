import { Injectable } from '@nestjs/common';
import { searchVideo } from '@open-dy/ai_coding_sdk/openapi';
import type { VideoSearchParams, CallOptions } from '@open-dy/ai_coding_sdk/openapi';

interface RawVideoItem {
  item_id?: string;
  title?: string;
  cover?: string;
  link?: string;
}

export interface VideoItem {
  itemId: string;
  title: string;
  cover: string;
}

interface SearchVideoResult {
  videos: VideoItem[];
  error?: string;
}

@Injectable()
export class VideoSearchService {
  private static readonly CACHE_TTL_MS = 10 * 60 * 1000;
  private cache = new Map<string, { expireAt: number; videos: VideoItem[] }>();

  private resolveItemId(item: RawVideoItem): string {
    const direct = typeof item.item_id === 'string' ? item.item_id.trim() : '';
    if (direct) return direct;
    const match = String(item.link ?? '').match(/\/video\/(\d+)/);
    return match?.[1] ?? '';
  }

  async search(
    keyword: string,
    count = 3,
    deviceId?: string,
    delegateToken?: string,
  ): Promise<SearchVideoResult> {
    const trimmed = (keyword ?? '').trim();
    if (!trimmed) return { videos: [] };

    const cacheKey = `${trimmed}::${count}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expireAt > Date.now()) return { videos: cached.videos };

    const parsedDevice = Number(deviceId);
    const params: VideoSearchParams = {
      keyword: trimmed,
      count,
      device_id: Number.isFinite(parsedDevice) && parsedDevice > 0 ? parsedDevice : 0,
    };

    const options: CallOptions = {};
    if (delegateToken) options.delegateToken = delegateToken;

    try {
      const resp = await searchVideo(params, options);
      const list = (resp?.data?.video_list ?? []) as RawVideoItem[];

      const videos: VideoItem[] = [];
      for (const item of list) {
        if (videos.length >= count) break;
        const itemId = this.resolveItemId(item);
        const cover = typeof item.cover === 'string' ? item.cover : '';
        if (!itemId || !cover) continue;
        videos.push({
          itemId,
          title: typeof item.title === 'string' ? item.title : '',
          cover,
        });
      }

      this.cache.set(cacheKey, { expireAt: Date.now() + VideoSearchService.CACHE_TTL_MS, videos });
      if (!videos.length) console.warn('[VideoSearch] 搜索成功但没有可用视频', keyword);
      return { videos };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[VideoSearch] searchVideo failed:', message);
      return { videos: [], error: message };
    }
  }

  async searchWithFallback(
    keywords: string[],
    count = 3,
    deviceId?: string,
    delegateToken?: string,
  ): Promise<SearchVideoResult> {
    for (const kw of keywords) {
      const result = await this.search(kw, count, deviceId, delegateToken);
      if (result.videos.length > 0) return result;
    }
    return { videos: [] };
  }
}