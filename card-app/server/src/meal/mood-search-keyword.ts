/**
 * 「今日下饭搭子」视频搜索关键词配置。
 * 按 15 组搭配所属的 7 类具体观看题材精准检索抖音视频（如泡面番搜治愈动漫、脱口秀搜脱口秀综艺、烧脑剧搜悬疑短剧），
 * 确保推荐封面与推荐方向题材高度一致；若细分题材未命中，再级联回退到观影心情词与下饭美食兜底词。
 */
export type WatchGenreKey =
  | 'food_doc'
  | 'anime_chill'
  | 'vlog_chill'
  | 'comedy_chill'
  | 'suspense_drama'
  | 'knowledge_doc'
  | 'talkshow_variety';

export const COMBO_GENRE_MAP: Record<string, WatchGenreKey> = {
  'malatang-chill': 'food_doc',
  'light-chill': 'vlog_chill',
  'home-chill': 'comedy_chill',
  'night-chill': 'anime_chill',
  'noodle-chill': 'vlog_chill',
  'malatang-brain': 'suspense_drama',
  'light-brain': 'knowledge_doc',
  'home-brain': 'suspense_drama',
  'night-brain': 'suspense_drama',
  'noodle-brain': 'suspense_drama',
  'malatang-noisy': 'talkshow_variety',
  'light-noisy': 'talkshow_variety',
  'home-noisy': 'talkshow_variety',
  'night-noisy': 'talkshow_variety',
  'noodle-noisy': 'talkshow_variety',
};

export const GENRE_SEARCH_KEYWORDS: Record<WatchGenreKey, string[]> = {
  food_doc: ['治愈美食纪录片', '深夜食堂美食', '街头烟火美食'],
  anime_chill: ['治愈番剧推荐', '治愈系动漫解说', '宫崎骏治愈动画'],
  vlog_chill: ['一人食治愈vlog', '独居慢生活vlog', '手作治愈日常'],
  comedy_chill: ['下饭家庭轻喜剧', '经典情景喜剧片段', '搞笑温馨日常'],
  suspense_drama: ['高能悬疑反转短剧', '烧脑悬疑剧解说', '悬疑推理故事'],
  knowledge_doc: ['高分科普纪录片', '趣味冷知识科普', '自然人文纪录片'],
  talkshow_variety: ['脱口秀搞笑名场面', '下饭搞笑综艺合集', '喜剧吐槽段子'],
};

export const MOOD_WATCH_KEYWORDS: Record<string, string[]> = {
  chill: ['治愈系日常vlog', '治愈美食纪录片'],
  brain: ['高分纪录片解说', '烧脑悬疑解说'],
  noisy: ['脱口秀搞笑名场面', '下饭搞笑综艺'],
};

export const FOOD_SEARCH_KEYWORD: Record<string, string> = {
  malatang: '麻辣烫火锅吃播',
  light: '减脂轻食美食',
  home: '家常菜美食视频',
  night: '夜宵炸鸡吃播',
  noodle: '面条美食吃播',
};

export const VIDEO_FALLBACK_KEYWORDS = ['下饭综艺推荐', '治愈美食纪录片', '下饭视频'];
