import { Injectable } from '@nestjs/common';
import { COMBOS, comboKey, findFood, findMood } from '../card-data/meal-matrix';

@Injectable()
export class MealService {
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
