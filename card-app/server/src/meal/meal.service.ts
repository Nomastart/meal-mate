import { Injectable } from '@nestjs/common';
import { COMBOS, comboKey, findFood, findMood } from '../card-data/meal-matrix';
import { censorImage } from '@open-dy/ai_coding_sdk/openapi';
import type { ImageCensorParams, CallOptions } from '@open-dy/ai_coding_sdk/openapi';
import { VideoSearchService } from '../common/video-search.service';
import { FOOD_SEARCH_KEYWORD, VIDEO_FALLBACK_KEYWORDS } from './mood-search-keyword';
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

    const advice = this.buildAdvice(combo.score, mood.id);

    const primary = FOOD_SEARCH_KEYWORD[foodId] ?? '';
    const keywords = primary ? [primary, ...VIDEO_FALLBACK_KEYWORDS] : VIDEO_FALLBACK_KEYWORDS;
    const result = await this.videoSearch.searchWithFallback(keywords, 3, deviceId, delegateToken);
    const videos = result.videos;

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

  private buildAdvice(score: number, moodId: string): string {
    if (score >= 90) {
      return '这组搭配非常稳，打开短视频搜关键词就能无缝开饭；记得备好纸巾，一口一个笑点或泪点都可能出现。';
    }
    if (score >= 80) {
      return '推荐先收藏关键词，边吃边搜；如果前两条不合胃口，换一个同题材的 UP 主往往就能对上。';
    }
    if (moodId === 'brain') {
      return '烧脑内容配饭容易漏细节，建议先吃两口垫垫，再进入正片，重要的反转就不会边嚼边错过。';
    }
    return '这一组偏「慢热型」，如果今天特别饿，可以先看前 3 分钟再决定要不要继续追。';
  }
}
