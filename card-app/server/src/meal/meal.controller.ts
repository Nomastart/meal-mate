import { Body, Controller, Get, Headers, HttpCode, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MealService } from './meal.service';
import { FOOD_TAGS, MOOD_TAGS, COMBOS } from '../card-data/meal-matrix';

function resolveDelegateToken(
  delegateToken?: string,
  authorization?: string,
): string | undefined {
  if (delegateToken && delegateToken.trim()) return delegateToken.trim();
  const m = typeof authorization === 'string' ? authorization.match(/^\s*Bearer\s+(.+)$/i) : null;
  return m?.[1]?.trim() || undefined;
}

@Controller('api')
export class MealController {
  constructor(private readonly mealService: MealService) {}

  /** 用户上传餐食照片后先调用本能力做图片安全检测（censorImage OpenAPI） */
  @Post('meal/audit-image')
  @HttpCode(200)
  async auditImage(
    @Body() body: { image_data?: string } | undefined,
    @Headers('x-dy-delegatetoken') delegateToken?: string,
    @Headers('authorization') authorization?: string,
  ): Promise<{
    success: boolean;
    data?: { pass: boolean; message?: string };
    message?: string;
  }> {
    const imageData = typeof body?.image_data === 'string' ? body.image_data : '';
    const token = resolveDelegateToken(delegateToken, authorization);
    const result = await this.mealService.auditImage(imageData, token);
    if (!result.pass) {
      return {
        success: false,
        data: result,
        message: result.message,
      };
    }
    return {
      success: true,
      data: result,
    };
  }

  /** 卡片侧通过 uploadFile multipart 上传后送审（censorImage OpenAPI） */
  @Post('meal/audit-image-upload')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(200)
  async auditImageUpload(
    @UploadedFile() file?: Express.Multer.File,
    @Headers('x-dy-delegatetoken') delegateToken?: string,
    @Headers('authorization') authorization?: string,
  ): Promise<{
    success: boolean;
    data?: { pass: boolean; message?: string };
    message?: string;
  }> {
    if (!file?.buffer || file.buffer.length === 0) {
      return { success: false, data: { pass: false, message: '未接收到图片文件，请重新上传' }, message: '未接收到图片文件，请重新上传' };
    }
    const imageData = file.buffer.toString('base64');
    const token = resolveDelegateToken(delegateToken, authorization);
    const result = await this.mealService.auditImage(imageData, token);
    if (!result.pass) {
      return { success: false, data: result, message: result.message };
    }
    return { success: true, data: result };
  }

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

  /** 生成《今日下饭菜单报告》：方向 + 关键词建议 + 下饭指数 + 配餐点评 + 真实视频推荐 */
  @Get('meal/report')
  @HttpCode(200)
  async getReport(
    @Query('food') food?: string,
    @Query('mood') mood?: string,
    @Headers('x-tt-device-id') deviceId?: string,
    @Headers('x-dy-delegatetoken') delegateToken?: string,
  ): Promise<{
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
      videos: { itemId: string; title: string; cover: string }[];
      totalCombos: number;
    };
    message?: string;
  }> {
    const report = await this.mealService.buildReport(food, mood, deviceId, delegateToken);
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