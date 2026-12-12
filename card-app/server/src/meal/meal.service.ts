import { Injectable } from '@nestjs/common';
import { COMBOS, comboKey, findFood, findMood } from '../card-data/meal-matrix';
import { censorImage } from '@open-dy/ai_coding_sdk/openapi';
import type { ImageCensorParams, CallOptions } from '@open-dy/ai_coding_sdk/openapi';
import { VideoSearchService } from '../common/video-search.service';
import {
  COMBO_GENRE_MAP,
  FOOD_SEARCH_KEYWORD,
  GENRE_SEARCH_KEYWORDS,
  MOOD_WATCH_KEYWORDS,
  VIDEO_FALLBACK_KEYWORDS,
} from './mood-search-keyword';
import type { VideoItem } from '../card-data/card-data.types';

export interface AuditImageResult {
  pass: boolean;
  /** 明确违规时提示内容不合规；审核未完成时提示审核未完成 */
  message?: string;
}

@Injectable()
export class MealService {
  constructor(private readonly videoSearch: VideoSearchService) {}

  /**
   * 用户上传餐食照片后先调用本能力做图片安全检测。
   * 明确命中违规结果时阻断后续流程并提示内容不合规；
   * 审核失败或未完成时阻断后续流程并返回审核未完成及重试提示；
   * 仅在审核调用成功且检测结果明确通过后放行。
   */
  async auditImage(imageDataBase64: string, delegateToken?: string): Promise<AuditImageResult> {
    const app_id = process.env.APP_ID;
    if (!app_id) {
      return {
        pass: false,
        message: '审核未完成，请稍后重试',
      };
    }
    if (!imageDataBase64) {
      return {
        pass: false,
        message: '未接收到图片数据，请重新上传',
      };
    }

    const params: ImageCensorParams = {
      app_id,
      image_data: imageDataBase64,
    };

    const options: CallOptions = {};
    if (delegateToken) {
      options.delegateToken = delegateToken;
    }

    let predicts: { hit?: boolean }[] | undefined;
    try {
      const resp = await censorImage(params, options);
      predicts = resp?.data?.predicts;
    } catch (error) {
      console.error('[MealService.auditImage] censorImage failed:', error);
      return {
        pass: false,
        message: '审核未完成，请稍后重试',
      };
    }

    if (!predicts || predicts.length === 0) {
      return {
        pass: false,
        message: '审核未完成，请稍后重试',
      };
    }

    const hit = predicts.some((item) => item?.hit === true);
    if (hit) {
      return {
        pass: false,
        message: '图片存在风险，请重新上传',
      };
    }

    return { pass: true };
  }

  /**
   * 依据菜品 + 心情生成《今日下饭菜单报告》。
   * 附带按今天吃的菜搜索的真实美食/吃播视频（可点击跳转播放页），
   * 级联兜底，搜索失败降级为空列表。
   */
  async buildReport(
    foodId?: string,
    moodId?: string,
    deviceId?: string,
    delegateToken?: string,
  ): Promise<{
    foodLabel: string;
    moodLabel: string;
    direction: string;
    keywords: string[];
    score: number;
    comment: string;
    theme: string;
    advice: string;
    videos: VideoItem[];
  } | null> {
    if (!foodId || !moodId) {
      return null;
    }

    const combo = COMBOS[comboKey(foodId, moodId)];
    const food = findFood(foodId);
    const mood = findMood(moodId);
    if (!combo || !food || !mood) {
      return null;
    }

    const advice = this.buildAdvice(combo.score, mood.id, food.label);

    const genre = COMBO_GENRE_MAP[comboKey(foodId, moodId)];
    const genreKeywords = genre ? GENRE_SEARCH_KEYWORDS[genre] : [];
    const keywords = [
      ...genreKeywords,
      combo.direction,
      ...combo.keywords.slice(0, 2),
      ...(MOOD_WATCH_KEYWORDS[moodId] ?? []),
      FOOD_SEARCH_KEYWORD[foodId] ?? '',
      ...VIDEO_FALLBACK_KEYWORDS,
    ];
    const result = await this.videoSearch.searchWithFallback(keywords, 3, deviceId, delegateToken);
    const videos = result.videos.slice(0, 2);

    return {
      foodLabel: food.label,
      moodLabel: mood.label,
      direction: combo.direction,
      keywords: combo.keywords,
      score: combo.score,
      comment: combo.comment,
      theme: combo.theme,
      advice,
      videos,
    };
  }

  private buildAdvice(score: number, moodId: string, foodLabel: string): string {
    if (score >= 90) {
      return `开饭贴士：${foodLabel}配这组绝对稳！点上方关键词或下方视频即可复制去搜，建议先备好餐巾纸，笑点或馋虫随时来袭。`;
    }
    if (score >= 80) {
      return `开饭贴士：这组属于越看越顺眼的下饭搭档，直接复制关键词去抖音搜合集，连播两集刚好配完这顿${foodLabel}。`;
    }
    if (moodId === 'brain') {
      return `开饭贴士：高能烧脑内容容易让人停下筷子，建议先吃两口${foodLabel}垫垫肚子再开倍速，关键反转一口都不漏。`;
    }
    return `开饭贴士：这一组偏慢热耐看型，趁${foodLabel}最热乎的前 3 分钟先挑一条高赞视频开看，渐入佳境最舒服。`;
  }
}
