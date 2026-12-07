import { test, expect } from '../sdk.mjs';

test('按钮反馈与 CTA 跳转', {
  tags: ['smoke', 'navigation'], checkpoints: ['卡内结果', '目标页'], requireFollow: true,
}, async ({ page }) => {
  await page.open('feed');
  const current = await page.snapshot();
  await page.require(current.controls.some(control => control.label === '按项目实际按钮替换'),
    '主路径前置状态不满足；保留持久态，另测恢复路径');
  await page.screenshot({ path: 'feed-ready.png' });
  await page.getByRole('button', { name: '按项目实际按钮替换' }).click();
  await expect(page).toContainText('按实际操作反馈替换');
  await page.checkpoint('卡内结果');
  await page.screenshot({ path: 'feed-result.png' });
  await page.follow('按实际宿主 CTA 替换');
  await expect(page).toHaveRoute('pages/detail/index');
  await expect(page).toContainText('按目标页实际业务内容替换');
  await page.checkpoint('目标页');
  await page.screenshot({ path: 'landing-ready.png' });
});
