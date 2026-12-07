import { HttpException, Injectable } from '@nestjs/common';
import type { CardData } from './card-data.types';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from './meal-matrix';

@Injectable()
export class CardDataService {
  /**
   * 组装 CardData payload。该接口必须保持轻量且耗时可界定。
   * 15 种组合结果已预计算，仅返回静态查询表，无数据库 / LLM / 外网依赖。
   */
  async buildCardData(_openId?: string, _delegateToken?: string): Promise<CardData> {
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
          combos: COMBOS,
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
  ): Promise<{ success: boolean; data: string }> {
    try {
      const payload = await this.buildCardData(openId, delegateToken);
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
