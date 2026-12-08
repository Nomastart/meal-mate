/**
 * 按「今天吃的菜」搜索抖音美食/吃播视频（抖音站内美食视频量大、命中率高）。
 * 兜底词用于级联：首词搜不到时依次尝试。
 */
export const FOOD_SEARCH_KEYWORD: Record<string, string> = {
  malatang: '麻辣烫火锅吃播',
  light: '减脂轻食美食',
  home: '家常菜美食视频',
  night: '夜宵炸鸡吃播',
  noodle: '面条美食吃播',
};

export const VIDEO_FALLBACK_KEYWORDS = ['美食探店', '美食吃播'];