/**
 * CardData 类型定义（SSOT）。
 * 「今日下饭搭子」兴趣卡：菜品标签 × 用餐心情 → 下饭视频推荐组合。
 * 扩展业务时改本文件，并同步 server/src/card-data/card-data.types.ts 与 buildCardData() 返回值。
 */

/** 菜品标签 */
export interface FoodTag {
  id: string;
  label: string;
  desc: string;
}

/** 用餐心情 */
export interface MoodTag {
  id: string;
  label: string;
}

/** 真实抖音视频推荐（可点击跳转播放页） */
export interface VideoItem {
  /** 未加密抖音视频 id */
  itemId: string;
  /** 视频标题 */
  title: string;
  /** 视频封面 */
  cover: string;
}

/** 单个组合的匹配结果（卡片阶段性结果） */
export interface ComboResult {
  /** 推荐下饭视频方向 */
  direction: string;
  /** 具体搜索关键词建议（不提供资源链接，仅推荐题材） */
  keywords: string[];
  /** 下饭指数 0-100 */
  score: number;
  /** 幽默配餐点评 */
  comment: string;
  /** 组合主题名 */
  theme: string;
  /** 真实视频推荐（可点击跳转播放页），搜索失败时为空 */
  videos?: VideoItem[];
}

/** 选择视图（首屏） */
export interface SelectViewPayload {
  title: string;
  subtitle: string;
  foodTags: FoodTag[];
  moods: MoodTag[];
  submitLabel: string;
  /** 菜品 → 内置 Q 版美食插画（预置素材，无用户上传），选中菜品时顶部餐盘切换展示 */
  illustrations?: Record<string, string>;
}

/** 结果视图（全部组合的查询表） */
export interface ResultViewPayload {
  rerollLabel: string;
  combos: Record<string, ComboResult>;
}

export interface CardDataViews {
  select: SelectViewPayload;
  result: ResultViewPayload;
}

export interface CardData {
  contractVersion: string;
  displayMode: string;
  views: CardDataViews;
  userState?: {
    hasMatched?: boolean;
  };
  meta?: {
    source?: string;
  };
}

/** 平台 dy_card/data 外层响应壳（固定） */
export interface DyCardApiResponse {
  success: boolean;
  data: string;
}
