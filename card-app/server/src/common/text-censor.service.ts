import { Injectable } from '@nestjs/common';
import { censorText } from '@open-dy/ai_coding_sdk/openapi';
import type { TextCensorParams, CallOptions } from '@open-dy/ai_coding_sdk/openapi';

/**
 * 文本内容安全检测（censorText）。
 *
 * 平台审核要求：
 * - 小程序内生成 / 返回的文本内容（视频标题、报告文案等）必须先经过内容安全检测；
 * - 命中风险的文本做【不展示处理】，不返回给前端；
 * - 检测失败或未完成时同样阻断展示，确保输出内容安全性（宁缺毋滥）。
 */
@Injectable()
export class TextCensorService {
  /**
   * 批量检测文本内容。
   * @returns 与输入等长的布尔数组：true = 安全可展示，false = 命中风险或检测失败（不展示）。
   */
  async batchCheck(contents: string[], delegateToken?: string): Promise<boolean[]> {
    if (!contents.length) return [];

    const app_id = process.env.APP_ID;
    if (!app_id) {
      // 无 app_id 视为检测未完成：全部按不安全处理，阻断展示
      return contents.map(() => false);
    }

    const params: TextCensorParams = {
      app_id,
      content: contents,
    };

    const options: CallOptions = {};
    if (delegateToken) options.delegateToken = delegateToken;

    try {
      const resp = await censorText(params, options);
      const results = (resp?.data ?? []) as {
        predicts?: { hit?: boolean }[];
      }[];

      // 逐条映射：明确 hit=false 才放行；其余（无 predicts / hit=true / 缺项）一律不展示
      const flags = contents.map((_, index) => {
        const item = results[index];
        const predicts = item?.predicts ?? [];
        if (!predicts.length) return false;
        const hit = predicts.some((p) => p?.hit === true);
        return !hit;
      });
      const filtered = flags.filter((ok) => !ok).length;
      if (filtered > 0) {
        console.warn(
          `[TextCensorService] censorText 拦截 ${filtered}/${contents.length} 条风险文本（不展示）`,
        );
      }
      return flags;
    } catch (error) {
      console.error('[TextCensorService] censorText failed:', error);
      // 检测失败或未完成：阻断展示
      return contents.map(() => false);
    }
  }
}
