import { HttpException, Injectable } from '@nestjs/common';
import type { CardData, ComboResult, VideoItem } from './card-data.types';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from './meal-matrix';
import { VideoSearchService } from '../common/video-search.service';
import {
  COMBO_GENRE_MAP,
  GENRE_SEARCH_KEYWORDS,
  VIDEO_FALLBACK_KEYWORDS,
  type WatchGenreKey,
} from '../meal/mood-search-keyword';

@Injectable()
export class CardDataService {
  /** 视频搜索整体预算，超时降级为空列表，保证 Feed 关键路径耗时可界定 */
  private static readonly VIDEO_BUDGET_MS = 4000;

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
   * 按 7 类具体观看题材并行检索真实视频（泡面番配动漫、脱口秀配脱口秀、悬疑剧配悬疑），
   * 搜索失败降级为空列表，不阻塞卡片渲染。
   */
  async buildCardData(
    _openId?: string,
    delegateToken?: string,
    deviceId?: string,
  ): Promise<CardData> {
    const genreKeys = Object.keys(GENRE_SEARCH_KEYWORDS) as WatchGenreKey[];
    const searches = await Promise.all(
      genreKeys.map(async (genre) => {
        const keywords = [...GENRE_SEARCH_KEYWORDS[genre], ...VIDEO_FALLBACK_KEYWORDS];
        const result = await this.withTimeout(
          this.videoSearch.searchWithFallback(keywords, 3, deviceId, delegateToken),
          CardDataService.VIDEO_BUDGET_MS,
          { videos: [] as VideoItem[] },
        );
        return { genre, videos: (result.videos ?? []).slice(0, 2) };
      }),
    );

    const videosByGenre: Partial<Record<WatchGenreKey, VideoItem[]>> = {};
    let anyFallbackVideos: VideoItem[] = [];
    for (const item of searches) {
      videosByGenre[item.genre] = item.videos;
      if (anyFallbackVideos.length === 0 && item.videos.length > 0) {
        anyFallbackVideos = item.videos;
      }
    }

    const combos: Record<string, ComboResult> = {};
    for (const [key, combo] of Object.entries(COMBOS)) {
      const genre = COMBO_GENRE_MAP[key];
      const matched = genre ? videosByGenre[genre] : undefined;
      combos[key] = {
        ...combo,
        videos: matched && matched.length > 0 ? matched : anyFallbackVideos,
      };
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
            malatang:
              'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/d1d5bc30b316.jpeg',
            light:
              'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dcd3deb598c0.jpeg',
            home:
              'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dbb16d254fdb.jpeg',
            night:
              'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/3712e281cf3c.jpeg',
            noodle:
              'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/b5397aba2e2a.jpeg',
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
