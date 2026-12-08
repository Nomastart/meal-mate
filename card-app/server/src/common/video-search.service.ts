import { Injectable } from '@nestjs/common';
import { searchVideo } from '@open-dy/ai_coding_sdk/openapi';
import type { VideoSearchParams } from '@open-dy/ai_coding_sdk/openapi';

/** 平台返回的单条视频结构（只声明用到的字段） */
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
  /** 失败原因，用于日志与降级判断 */
  error?: string;
}

/**
 * 真实抖音视频搜索。
 * 推荐结果里直接给出可点击跳转的真实视频，避免只给文字方向。
 * 失败时降级为空列表，不阻塞主流程。
 */
@Injectable()
export class VideoSearchService {
  private static readonly CACHE_TTL_MS = 10 * 60 * 1000;
  private cache = new Map<string, { expireAt: number; videos: VideoItem[] }>();

  /** 从同条数据里解析视频 id：优先 item_id，其次从 link 的 /video/{id} 提取 */
  private resolveItemId(item: RawVideoItem): string {
    const direct = typeof item.item_id === 'string' ? item.item_id.trim() : '';
    if (direct) {
      return direct;
    }
    const match = String(item.link ?? '').match(/\/video\/(\d+)/);
    return match?.[1] ?? '';
  }

  /**
   * 按关键词搜索真实视频。
   * @param keyword 搜索关键词
   * @param count 需要条数
   * @param deviceId 设备 id（平台请求头透传）
   */
  async search(
    keyword: string,
    count = 3,
    deviceId?: string,
  ): Promise<SearchVideoResult> {
    const trimmed = (keyword ?? '').trim();
    if (!trimmed) {
      return { videos: [] };
    }

    const cacheKey = `${trimmed}::${count}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expireAt > Date.now()) {
      return { videos: cached.videos };
    }

    // device_id 为必填入参；缺少可信值时使用稳定的占位值，保证接口可调用
    const parsedDevice = Number(deviceId);
    const params: VideoSearchParams = {
      keyword: trimmed,
      count,
      device_id: Number.isFinite(parsedDevice) && parsedDevice > 0 ? parsedDevice : 0,
    };

    try {
      const resp = await searchVideo(params);
      const list = (resp?.data?.video_list ?? []) as RawVideoItem[];

      const videos: VideoItem[] = [];
      for (const item of list) {
        if (videos.length >= count) {
          break;
        }
        const itemId = this.resolveItemId(item);
        const cover = typeof item.cover === 'string' ? item.cover : '';
        // 无 id 或无封面的条目跳过，绝不编造
        if (!itemId || !cover) {
          continue;
        }
        videos.push({
          itemId,
          title: typeof item.title === 'string' ? item.title : '',
          cover,
        });
      }

      this.cache.set(cacheKey, {
        expireAt: Date.now() + VideoSearchService.CACHE_TTL_MS,
        videos,
      });

      if (!videos.length) {
        console.warn('[VideoSearch] 搜索成功但没有可用视频', keyword);
      }
      return { videos };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[VideoSearch] searchVideo failed:', message);
      return { videos: [], error: message };
    }
  }
}
