import { HttpException, Injectable } from '@nestjs/common';
import type { CardData, ComboResult, VideoItem } from './card-data.types';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from './meal-matrix';
import { VideoSearchService } from '../common/video-search.service';
import { MOOD_SEARCH_KEYWORD } from '../meal/mood-search-keyword';

@Injectable()
export class CardDataService {
  /** 视频搜索整体预算，超时降级为空列表，保证 Feed 关键路径耗时可界定 */
  private static readonly VIDEO_BUDGET_MS = 3000;

  constructor(private readonly videoSearch: VideoSearchService) {}

  private withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    return new Promise<T>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(fallback);
        }
      }, ms);
      promise
        .then((value) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(value);
          }
        })
        .catch(() => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(fallback);
          }
        });
    });
  }

  /**
   * 组装 CardData payload。
   * 15 种组合结果预计算；真实视频按用餐心情聚合搜索（3 次、带缓存与超时预算），
   * 搜索失败降级为空列表，不阻塞卡片渲染。
   */
  async buildCardData(
    _openId?: string,
    _delegateToken?: string,
    deviceId?: string,
  ): Promise<CardData> {
    const moodIds = MOOD_TAGS.map((mood) => mood.id);
    const searches = await Promise.all(
      moodIds.map(async (moodId) => {
        const keyword = MOOD_SEARCH_KEYWORD[moodId];
        if (!keyword) {
          return { moodId, videos: [] as VideoItem[] };
        }
        const result = await this.withTimeout(
          this.videoSearch.search(keyword, 3, deviceId),
          CardDataService.VIDEO_BUDGET_MS,
          { videos: [] as VideoItem[] },
        );
        return { moodId, videos: result.videos ?? [] };
      }),
    );

    const videosByMood: Record<string, VideoItem[]> = {};
    for (const item of searches) {
      videosByMood[item.moodId] = item.videos;
    }

    const combos: Record<string, ComboResult> = {};
    for (const [key, combo] of Object.entries(COMBOS)) {
      const moodId = key.split('-')[1] ?? '';
      combos[key] = { ...combo, videos: videosByMood[moodId] ?? [] };
    }

    return {
      contractVersion: '1.0.0',
      displayMode: 'select',
      views: {
        select: {
          title: '今日下饭搭子',
          subtitle: '动筷子前 5 秒，帮你选好今天边吃边看什么',
          foodTags: FOOD_TAGS,
          moods: MOOD_TAGS,
          submitLabel: '帮我匹配',
          cameraLabel: '拍张照',
          cameraHint: '拍下眼前的饭，再选个口味标签',
        },
        result: {
          rerollLabel: '换一盘菜 / 换个搭子',
          combos,
        },
      },
      userState: {
        hasMatched: false,
      },
      meta: {
        source: 'meal-matrix',
      },
    };
  }

  async buildDyCardResponse(
    openId?: string,
    delegateToken?: string,
    deviceId?: string,
  ): Promise<{ success: boolean; data: string }> {
    try {
      const payload = await this.buildCardData(openId, delegateToken, deviceId);
      return {
        success: true,
        data: JSON.stringify(payload),
      };
    } catch (error: unknown) {
      if (error instanceof HttpException && error.getStatus() === 503) throw error;
      const message = error instanceof Error ? error.message : '获取卡片数据失败';
      console.error('[CardData] build failed:', error);
      return {
        success: false,
        data: JSON.stringify({ error: message }),
      };
    }
  }
}
