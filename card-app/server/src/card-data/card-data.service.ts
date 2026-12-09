import { HttpException, Injectable } from '@nestjs/common';
import type { CardData, ComboResult, VideoItem } from './card-data.types';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from './meal-matrix';
import { VideoSearchService } from '../common/video-search.service';
import { FOOD_SEARCH_KEYWORD, VIDEO_FALLBACK_KEYWORDS } from '../meal/mood-search-keyword';

@Injectable()
export class CardDataService {
  /** 视频搜索整体预算，超时降级为空列表，保证 Feed 关键路径耗时可界定 */
  private static readonly VIDEO_BUDGET_MS = 4000;

  constructor(private readonly videoSearch: VideoSearchService) {}

  private withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    return new Promise<T>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; resolve(fallback); }
      }, ms);
      promise
        .then((value) => {
          if (!settled) { settled = true; clearTimeout(timer); resolve(value); }
        })
        .catch(() => {
          if (!settled) { settled = true; clearTimeout(timer); resolve(fallback); }
        });
    });
  }

  /**
   * 组装 CardData payload。
   * 按每种菜品搜索真实美食/吃播视频（5 路并行 + 级联兜底 + 超时预算），
   * 搜索失败降级为空列表，不阻塞卡片渲染。结果按 foodId 附挂到组合上。
   */
  async buildCardData(
    _openId?: string,
    delegateToken?: string,
    deviceId?: string,
  ): Promise<CardData> {
    const searches = await Promise.all(
      FOOD_TAGS.map(async (food) => {
        const primary = FOOD_SEARCH_KEYWORD[food.id] ?? '';
        const keywords = primary ? [primary, ...VIDEO_FALLBACK_KEYWORDS] : VIDEO_FALLBACK_KEYWORDS;
        const result = await this.withTimeout(
          this.videoSearch.searchWithFallback(keywords, 3, deviceId, delegateToken),
          CardDataService.VIDEO_BUDGET_MS,
          { videos: [] as VideoItem[] },
        );
        return { foodId: food.id, videos: result.videos ?? [] };
      }),
    );

    const videosByFood: Record<string, VideoItem[]> = {};
    for (const item of searches) {
      videosByFood[item.foodId] = item.videos;
    }

    const combos: Record<string, ComboResult> = {};
    for (const [key, combo] of Object.entries(COMBOS)) {
      const foodId = key.split('-')[0] ?? '';
      combos[key] = { ...combo, videos: videosByFood[foodId] ?? [] };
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
          illustrations: {
            malatang: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/d1d5bc30b316.jpeg',
            light: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dcd3deb598c0.jpeg',
            home: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dbb16d254fdb.jpeg',
            night: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/3712e281cf3c.jpeg',
            noodle: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/b5397aba2e2a.jpeg',
          },
        },
        result: {
          rerollLabel: '换一盘菜 / 换个搭子',
          combos,
        },
      },
      userState: { hasMatched: false },
      meta: { source: 'meal-matrix' },
    };
  }

  async buildDyCardResponse(
    openId?: string,
    delegateToken?: string,
    deviceId?: string,
  ): Promise<{ success: boolean; data: string }> {
    try {
      const payload = await this.buildCardData(openId, delegateToken, deviceId);
      return { success: true, data: JSON.stringify(payload) };
    } catch (error: unknown) {
      if (error instanceof HttpException && error.getStatus() === 503) throw error;
      const message = error instanceof Error ? error.message : '获取卡片数据失败';
      console.error('[CardData] build failed:', error);
      return { success: false, data: JSON.stringify({ error: message }) };
    }
  }
}