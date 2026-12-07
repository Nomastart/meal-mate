import type { FoodTag, MoodTag, ComboResult } from './card-data.types';

/**
 * 「今日下饭搭子」匹配矩阵（单一事实源）。
 * 卡片（CardData）与落地页（meal 接口）共用同一套规则，保证卡页结果一致。
 * 仅推荐题材与搜索关键词，不提供任何视频资源链接，符合内容合规要求。
 */

export const FOOD_TAGS: FoodTag[] = [
  { id: 'malatang', label: '麻辣烫/火锅', desc: '越辣越上头' },
  { id: 'light', label: '减脂轻食', desc: '清爽无负担' },
  { id: 'home', label: '家常小炒', desc: '荤素都下饭' },
  { id: 'night', label: '夜宵炸鸡', desc: '深夜的快乐' },
  { id: 'noodle', label: '一人食面条', desc: '简单也治愈' },
];

export const MOOD_TAGS: MoodTag[] = [
  { id: 'chill', label: '想放空解压' },
  { id: 'brain', label: '想看剧情烧脑' },
  { id: 'noisy', label: '想听热闹吐槽' },
];

export const COMBOS: Record<string, ComboResult> = {
  'malatang-chill': {
    direction: '治愈系美食纪录片',
    keywords: ['深夜食堂', '街头美食', '慢食记'],
    score: 92,
    comment: '辣得冒汗，配治愈慢镜头，辣度刚好、心率也刚好',
    theme: '热气腾腾的治愈夜',
  },
  'malatang-brain': {
    direction: '烧脑悬疑短剧',
    keywords: ['悬疑反转', '迷雾剧场', '高能烧脑'],
    score: 78,
    comment: '麻辣够劲、悬疑够呛，辣到一半可能忘了剧情',
    theme: '又辣又烧脑',
  },
  'malatang-noisy': {
    direction: '吐槽向脱口秀综艺',
    keywords: ['脱口秀吐槽', '热梗合集', '下饭综艺'],
    score: 90,
    comment: '越辣越上头、吐槽越看越爽，嘴和耳朵都很忙',
    theme: '麻辣配热梗',
  },
  'light-chill': {
    direction: '治愈手作慢生活 Vlog',
    keywords: ['慢生活vlog', '手作治愈', '清晨记录'],
    score: 88,
    comment: '吃得清爽、看得也治愈，热量为零但快乐不打折',
    theme: '轻盈治愈餐',
  },
  'light-brain': {
    direction: '高分知识纪录片',
    keywords: ['知识纪录片', '冷知识', '高分科普'],
    score: 80,
    comment: '嘴里无负担、脑里全负担，知识也算膳食纤维',
    theme: '轻食配硬核',
  },
  'light-noisy': {
    direction: '美食探店吐槽综艺',
    keywords: ['探店吐槽', '吃播唠嗑', '美食综艺'],
    score: 85,
    comment: '看别人大吃大喝、自己嚼水煮菜，惨但快乐着',
    theme: '眼馋但不破功',
  },
  'home-chill': {
    direction: '家常叙事轻喜剧',
    keywords: ['家庭喜剧', '轻松治愈', '温暖日常'],
    score: 93,
    comment: '荤素搭配、笑点也搭配，这是最舒服的一顿',
    theme: '家的味道最下饭',
  },
  'home-brain': {
    direction: '剧情长剧',
    keywords: ['烧脑剧情', '长篇反转', '高分剧集'],
    score: 76,
    comment: '妈妈的菜配复杂剧情，一口饭一回头，信息量管饱',
    theme: '下饭也上头',
  },
  'home-noisy': {
    direction: '生活向吐槽综艺',
    keywords: ['生活综艺', '家长里短', '熟人唠嗑'],
    score: 91,
    comment: '饭香人吵，像极了饭桌上的大家庭',
    theme: '热热闹闹的饭桌',
  },
  'night-chill': {
    direction: '深夜治愈泡面番',
    keywords: ['治愈动画', '泡面番', '深夜慢番'],
    score: 95,
    comment: '炸鸡配番、深夜顶级享受，罪恶感为零',
    theme: '深夜的快乐加倍',
  },
  'night-brain': {
    direction: '悬疑短篇剧',
    keywords: ['悬疑短剧', '高能反转', '夜半惊魂'],
    score: 70,
    comment: '零食都顾不上了，剧太抓人，鸡凉了都还在看',
    theme: '夜宵配悬念',
  },
  'night-noisy': {
    direction: '搞笑吐槽脱口秀',
    keywords: ['搞笑脱口秀', '吐槽段子', '深夜乐子'],
    score: 89,
    comment: '边啃边笑，邻居家该来敲门了',
    theme: '深夜放声大笑',
  },
  'noodle-chill': {
    direction: '一人食治愈 Vlog',
    keywords: ['一人食vlog', '治愈日常', '独居生活'],
    score: 94,
    comment: '一碗面一部番，孤独但被治愈了',
    theme: '一人食也温暖',
  },
  'noodle-brain': {
    direction: '烧脑悬疑网剧',
    keywords: ['悬疑网剧', '反转剧情', '沉浸追剧'],
    score: 72,
    comment: '吸面的速度跟不上反转的速度',
    theme: '一碗面一份悬念',
  },
  'noodle-noisy': {
    direction: '吐槽向综艺/方言喜剧',
    keywords: ['方言喜剧', '吐槽综艺', '面馆热评'],
    score: 87,
    comment: '面馆的热气配上热评，热闹得像自己也在饭桌旁',
    theme: '呼噜呼噜配热评',
  },
};

export function comboKey(foodId: string, moodId: string): string {
  return `${foodId}-${moodId}`;
}

export function findCombo(foodId: string, moodId: string): ComboResult | undefined {
  return COMBOS[comboKey(foodId, moodId)];
}

export function findFood(foodId: string): FoodTag | undefined {
  return FOOD_TAGS.find((f) => f.id === foodId);
}

export function findMood(moodId: string): MoodTag | undefined {
  return MOOD_TAGS.find((m) => m.id === moodId);
}
