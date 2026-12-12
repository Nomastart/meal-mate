import { Injectable } from '@nestjs/common';
import { searchVideo } from '@open-dy/ai_coding_sdk/openapi';
import type { VideoSearchParams, CallOptions } from '@open-dy/ai_coding_sdk/openapi';
import { TextCensorService } from './text-censor.service';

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

  constructor(private readonly textCensor: TextCensorService) {}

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
        const rawCover = typeof item.cover === 'string' ? item.cover.trim() : '';
        const cover = rawCover.replace(/^http:\/\//i, 'https://');
        if (!itemId || !cover) continue;
        const cleanTitle =
          typeof item.title === 'string'
            ? item.title.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
            : '';
        videos.push({
          itemId,
          title: cleanTitle,
          cover,
        });
      }

      // 内容安全检测（censorText）：视频标题属平台返回的外部文本，
      // 命中风险的标题做【不展示处理】（过滤对应视频），检测失败同样阻断展示。
      const safeVideos = await this.filterUnsafeTitles(videos, delegateToken);

      this.cache.set(cacheKey, { expireAt: Date.now() + VideoSearchService.CACHE_TTL_MS, videos: safeVideos });
      if (!safeVideos.length) console.warn('[VideoSearch] 内容安全过滤后无可用视频', keyword);
      return { videos: safeVideos };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[VideoSearch] searchVideo failed:', message);
      return { videos: [], error: message };
    }
  }

  /**
   * 对视频标题做文本内容安全检测：
   * - 命中风险词的标题 → 对应视频整体不展示（不展示处理）；
   * - 检测失败或未完成 → 同样不展示，确保输出内容安全性。
   */
  private async filterUnsafeTitles(videos: VideoItem[], delegateToken?: string): Promise<VideoItem[]> {
    if (!videos.length) return videos;

    // 标题为空的视频无法送审，直接视为不安全
    const contents = videos.map((v) => v.title || ' ');
    const safeFlags = await this.textCensor.batchCheck(contents, delegateToken);

    const filtered = videos.filter((_, index) => safeFlags[index] === true);
    const removed = videos.length - filtered.length;
    if (removed > 0) {
      console.warn(`[VideoSearch] 内容安全检测过滤 ${removed} 条视频（命中风险或检测未完成）`);
    }
    return filtered;
  }

  async searchWithFallback(
    keywords: string[],
    count = 3,
    deviceId?: string,
    delegateToken?: string,
  ): Promise<SearchVideoResult> {
    const uniqueKeywords = Array.from(
      new Set(keywords.map((kw) => (kw ?? '').trim()).filter(Boolean)),
    );
    for (const kw of uniqueKeywords) {
      const result = await this.search(kw, count, deviceId, delegateToken);
      if (result.videos.length > 0) return result;
    }
    return { videos: [] };
  }
}
