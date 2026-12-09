/**
 * CardData 类型定义（服务端镜像，与 opencard/card-data/types.ts 保持同步）。
 */

export interface FoodTag {
  id: string;
  label: string;
  desc: string;
}

export interface MoodTag {
  id: string;
  label: string;
}

export interface VideoItem {
  itemId: string;
  title: string;
  cover: string;
}

export interface ComboResult {
  direction: string;
  keywords: string[];
  score: number;
  comment: string;
  theme: string;
  videos?: VideoItem[];
}

export interface SelectViewPayload {
  title: string;
  subtitle: string;
  foodTags: FoodTag[];
  moods: MoodTag[];
  submitLabel: string;
  /** 菜品 → 内置 Q 版美食插画（预置素材，无用户上传），选中菜品时顶部餐盘切换展示 */
  illustrations: Record<string, string>;
}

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

export interface DyCardApiResponse {
  success: boolean;
  data: string;
}
