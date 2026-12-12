/**
 * 「今日下饭搭子」视频搜索关键词配置。
 * 优先按用户的「下饭观看心情 / 推荐题材」检索真实下饭节目/纪录片/Vlog/综艺，
 * 若细分词未命中或被内容安全过滤，再级联回退到对应菜品美食视频与通用下饭兜底词，兼顾贴题度与命中率。
 */
export const MOOD_WATCH_KEYWORDS: Record<string, string[]> = {
  chill: ['治愈美食纪录片', '一人食治愈vlog', '慢生活日常vlog'],
  brain: ['高分纪录片解说', '悬疑反转短剧', '冷知识科普'],
  noisy: ['下饭搞笑综艺', '脱口秀吐槽合集', '搞笑探店吐槽'],
};

export const FOOD_SEARCH_KEYWORD: Record<string, string> = {
  malatang: '麻辣烫火锅吃播',
  light: '减脂轻食美食',
  home: '家常菜美食视频',
  night: '夜宵炸鸡吃播',
  noodle: '面条美食吃播',
};

export const VIDEO_FALLBACK_KEYWORDS = ['下饭美食纪录片', '美食探店', '美食吃播'];
