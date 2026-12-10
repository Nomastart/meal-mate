/**
 * 配餐海报页面间数据传递与菜品素材共享。
 * 报告页 navigateTo 前写入，海报页读取，避免重新请求报告接口。
 */

/** 菜品 → 内置 Q 版美食插画（预设素材，无 UGC），与兴趣卡同一套素材 */
export const FOOD_ILLUSTRATIONS: Record<string, string> = {
  malatang: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/d1d5bc30b316.jpeg',
  light: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dcd3deb598c0.jpeg',
  home: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dbb16d254fdb.jpeg',
  night: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/3712e281cf3c.jpeg',
  noodle: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/b5397aba2e2a.jpeg',
}

/** 菜品 → 兜底 emoji（插画加载失败时绘制，保证海报顶部圆区总有内容） */
export const FOOD_EMOJIS: Record<string, string> = {
  malatang: '🍲',
  light: '🥗',
  home: '🍳',
  night: '🍗',
  noodle: '🍜',
}

/** 海报绘制所需的报告数据（从完整报告中提取） */
export interface PosterReportData {
  foodLabel: string
  moodLabel: string
  direction: string
  keywords: string[]
  score: number
  comment: string
  theme: string
}

export interface PosterPayload {
  report: PosterReportData
  foodId: string
}

let payload: PosterPayload | null = null

/** 报告页跳转海报页前写入数据 */
export function setPosterPayload(data: PosterPayload) {
  payload = data
}

/** 海报页读取数据；未写入时返回 null */
export function getPosterPayload(): PosterPayload | null {
  return payload
}
