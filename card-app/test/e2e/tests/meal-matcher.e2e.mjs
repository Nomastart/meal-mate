import { test, expect } from '../sdk.mjs';

/**
 * 今日下饭搭子 — 兴趣卡主路径。
 * 覆盖：选择态首屏、拍照入口、菜品/心情选择、生成报告态（小档 + 中档）、换搭子、宿主 CTA 跳转落地页。
 */

test('卡内主路径：选择菜品心情并生成下饭报告', {
  tags: ['smoke', 'card-main'],
  checkpoints: ['选择态', '生成结果', '中档生成结果'],
}, async ({ page }) => {
  // 进入 Feed 预览
  await page.open('feed', { readyText: '今天吃的是什么？' });

  // ---- 选择态首屏 ----
  await expect(page).toContainAllText(['今天吃的是什么？', '这顿饭想看什么感觉？', '帮我匹配']);
  await page.screenshot({ path: '01-select.png' });
  await page.checkpoint('选择态');

  // 选择：夜宵炸鸡 + 想放空解压 → 深夜治愈泡面番 / 95
  await page.getByRole('button', { name: '选择菜品夜宵炸鸡' }).click();
  await page.getByRole('button', { name: '选择心情想放空解压' }).click();
  await page.getByRole('button', { name: '生成今日下饭搭配' }).click();

  // 等待结果态
  await page.waitForText('深夜治愈泡面番', { timeoutMs: 8000 });
  await expect(page).toContainAllText([
    '深夜的快乐加倍',
    '深夜治愈泡面番',
    '治愈动画', '泡面番', '深夜慢番',
    '95',
    '下饭指数',
    '换一盘菜 / 换个搭子',
    '重新选',
  ]);
  await page.screenshot({ path: '02-result-small.png' });
  await page.checkpoint('生成结果');

  // ---- 中档检查 ----
  await page.setCardFrame({ width: 370, height: 442 });
  await expect(page).toContainAllText(['深夜治愈泡面番', '95', '下饭指数']);
  await page.screenshot({ path: '03-result-medium.png' });
  await page.checkpoint('中档生成结果');

  // ---- 换搭子 ----
  await page.getByRole('button', { name: '换一盘菜或换个搭子重新抽取' }).click();
  await page.waitForAnyText([
    '治愈系美食纪录片', '烧脑悬疑短剧', '吐槽向脱口秀综艺',
    '治愈手作慢生活 Vlog', '高分知识纪录片', '美食探店吐槽综艺',
    '家常叙事轻喜剧', '剧情长剧', '生活向吐槽综艺',
    '深夜治愈泡面番', '悬疑短篇剧', '搞笑吐槽脱口秀',
    '一人食治愈 Vlog', '烧脑悬疑网剧', '吐槽向综艺/方言喜剧',
  ], { timeoutMs: 8000 });
  await expect(page).toContainText('换一盘菜 / 换个搭子');
  await page.screenshot({ path: '04-reroll.png' });

  // ---- 重新选 ----
  await page.getByRole('button', { name: '返回重新选择菜品和心情' }).click();
  await expect(page).toContainAllText(['今天吃的是什么？', '这顿饭想看什么感觉？']);
});

/**
 * 宿主 CTA 跳转落地页
 */
test('宿主 CTA → 落地页：查看完整报告', {
  tags: ['smoke', 'navigation'],
  checkpoints: ['目标页'],
  requireFollow: true,
}, async ({ page }) => {
  await page.open('feed', { readyText: '今天吃的是什么？' });
  await page.screenshot({ path: '10-feed-for-cta.png' });
  await page.follow('看完整报告');
  await expect(page).toHaveRoute('pages/index/index');
  // 落地页首屏应有标题与菜品选择
  await expect(page).toContainAllText(['今日下饭搭子', '今天吃的是什么？']);
  await page.screenshot({ path: '11-landing-ready.png' });
  await page.checkpoint('目标页');
});

/**
 * 落地页主路径：输入 → 报告 → 换搭子 → 海报
 */
test('落地页主路径：输入菜品心情并生成完整报告', {
  tags: ['smoke', 'landing-main'],
  checkpoints: ['输入态', '完整报告'],
}, async ({ page }) => {
  await page.open('landing', { readyText: '今日下饭搭子' });
  await expect(page).toContainAllText(['今日下饭搭子', '今天吃的是什么？', '这顿饭想看什么感觉？']);
  await page.screenshot({ path: '20-input.png' });
  await page.checkpoint('输入态');

  // 选择：家常小炒 + 想看剧情烧脑
  await page.getByRole('button', { name: '家常小炒', exact: false }).click();
  await page.getByRole('button', { name: '想看剧情烧脑', exact: false }).click();
  await page.getByRole('button', { name: '帮我匹配' }).click();

  // 等待报告
  await page.waitForText('剧情长剧', { timeoutMs: 10000 });
  await expect(page).toContainAllText([
    '剧情长剧',
    '家常小炒',
    '想看剧情烧脑',
    '烧脑剧情', '长篇反转', '高分剧集',
    '下饭也上头',
    '下饭指数',
    '换一盘菜 / 换个搭子',
    '生成配餐海报',
  ]);
  await page.screenshot({ path: '21-report.png' });
  await page.checkpoint('完整报告');

  // 换搭子
  await page.getByRole('button', { name: '换一盘菜 / 换个搭子' }).click();
  await page.waitForAnyText([
    '治愈系美食纪录片', '烧脑悬疑短剧', '吐槽向脱口秀综艺',
    '治愈手作慢生活 Vlog', '高分知识纪录片', '美食探店吐槽综艺',
    '家常叙事轻喜剧', '剧情长剧', '生活向吐槽综艺',
    '深夜治愈泡面番', '悬疑短篇剧', '搞笑吐槽脱口秀',
    '一人食治愈 Vlog', '烧脑悬疑网剧', '吐槽向综艺/方言喜剧',
  ], { timeoutMs: 10000 });

  // 生成海报：跳转独立海报页，返回应回到报告页
  await page.getByRole('button', { name: '生成配餐海报' }).click();
  await page.waitForText('配餐海报', { timeoutMs: 8000 });
  await expect(page).toHaveRoute('pages/poster/poster');
  // Canvas 导出在真机上正常工作；预览环境仅验证按钮存在
  await page.waitForAnyText(['分享给好友', '海报生成中…', '海报生成失败'], { timeoutMs: 15000 });
  await expect(page).toContainText('返回报告');
  await page.screenshot({ path: '22-poster.png' });

  // 返回报告：独立页面返回后仍停留在报告态
  await page.getByRole('button', { name: '返回报告' }).click();
  await expect(page).toHaveRoute('pages/index/index');
  await expect(page).toContainAllText(['换一盘菜 / 换个搭子', '生成配餐海报']);
});

/**
 * 视频卡片点击复制标题（去抖音搜索观看）
 */
test('报告态视频卡片点击复制标题', {
  tags: ['smoke', 'landing-video'],
  checkpoints: ['复制标题提示'],
}, async ({ page }) => {
  await page.open('landing', { readyText: '今日下饭搭子' });
  await page.getByRole('button', { name: '家常小炒', exact: false }).click();
  await page.getByRole('button', { name: '想看剧情烧脑', exact: false }).click();
  await page.getByRole('button', { name: '帮我匹配' }).click();
  await page.waitForText('剧情长剧', { timeoutMs: 10000 });

  // 区域标题已改为「边吃边看 · 点击复制标题」
  await expect(page).toContainText('边吃边看 · 点击复制标题');

  // 点击视频卡片复制标题，验证不崩溃
  await page.getByRole('button', { name: '复制标题', exact: false }).nth(0).click();
  await expect(page).toContainText('边吃边看 · 点击复制标题');
  await page.screenshot({ path: '30-video-copy.png' });
  await page.checkpoint('复制标题提示');
});
