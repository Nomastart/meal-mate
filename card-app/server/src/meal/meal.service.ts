import { Injectable } from '@nestjs/common';
import { COMBOS, comboKey, findFood, findMood } from '../card-data/meal-matrix';
import { censorImage } from '@open-dy/ai_coding_sdk/openapi';
import type { ImageCensorParams } from '@open-dy/ai_coding_sdk/openapi';

export interface AuditImageResult {
  pass: boolean;
  /** 明确违规时提示内容不合规；审核未完成时提示审核未完成 */
  message?: string;
}

@Injectable()
export class MealService {
  constructor() {}

  /**
   * 用户上传餐食照片后先调用本能力做图片安全检测。
   * 明确命中违规结果时阻断后续流程并提示内容不合规；
   * 审核失败或未完成时阻断后续流程并返回审核未完成及重试提示；
   * 仅在审核调用成功且检测结果明确通过后放行。
   */
  async auditImage(imageDataBase64: string): Promise<AuditImageResult> {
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

    let predicts: { hit?: boolean }[] | undefined;
    try {
      const resp = await censorImage(params);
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
   * 仅推荐题材方向与搜索关键词，不提供视频资源链接。
   */
  buildReport(
    foodId?: string,
    moodId?: string,
  ): {
    foodLabel: string;
    moodLabel: string;
    direction: string;
    keywords: string[];
    score: number;
    comment: string;
    theme: string;
    advice: string;
  } | null {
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

    return {
      foodLabel: food.label,
      moodLabel: mood.label,
      direction: combo.direction,
      keywords: combo.keywords,
      score: combo.score,
      comment: combo.comment,
      theme: combo.theme,
      advice,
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
