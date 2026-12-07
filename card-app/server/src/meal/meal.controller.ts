import { Controller, Get, HttpCode, Query } from '@nestjs/common';
import { MealService } from './meal.service';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from '../card-data/meal-matrix';

@Controller('api')
export class MealController {
  constructor(private readonly mealService: MealService) {}

  /** 选项列表：菜品标签与用餐心情 */
  @Get('meal/options')
  @HttpCode(200)
  getOptions(): {
    success: boolean;
    data: {
      foodTags: { id: string; label: string; desc: string }[];
      moods: { id: string; label: string }[];
    };
  } {
    return {
      success: true,
      data: {
        foodTags: FOOD_TAGS,
        moods: MOOD_TAGS,
      },
    };
  }

  /** 生成《今日下饭菜单报告》：方向 + 关键词建议 + 下饭指数 + 配餐点评 */
  @Get('meal/report')
  @HttpCode(200)
  getReport(
    @Query('food') food?: string,
    @Query('mood') mood?: string,
  ): {
    success: boolean;
    data?: {
      foodLabel: string;
      moodLabel: string;
      direction: string;
      keywords: string[];
      score: number;
      comment: string;
      theme: string;
      advice: string;
      totalCombos: number;
    };
    message?: string;
  } {
    const report = this.mealService.buildReport(food, mood);
    if (!report) {
      return {
        success: false,
        message: '请选择菜品和用餐心情后再生成报告',
      };
    }
    return {
      success: true,
      data: { ...report, totalCombos: Object.keys(COMBOS).length },
    };
  }
}
