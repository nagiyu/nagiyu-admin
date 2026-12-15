import { test, expect } from '@playwright/test';
import { SEED_EVENTS } from './support/seed';

/**
 * エラー履歴の権限。
 * ロールはリクエストヘッダ x-test-user-roles で切り替わり、サーバーとクライアントの
 * セッションの両方に効く。user-manager は errors:read を持たない (users:read は持つため、
 * ミドルウェアの判定は通る)。
 */
test.describe('errors:read を持たないロール', () => {
  test.use({ extraHTTPHeaders: { 'x-test-user-roles': 'user-manager' } });

  test('一覧は「アクセス権限がありません」になり、履歴は出ない', async ({ page }) => {
    await page.goto('/errors?period=all');

    await expect(page.getByText('アクセス権限がありません')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(0);
    await expect(page.getByText(SEED_EVENTS[0].title)).toHaveCount(0);
  });

  test('詳細は「アクセス権限がありません」になり、履歴の内容は出ない', async ({ page }) => {
    const target = SEED_EVENTS[0];
    await page.goto(
      `/errors/${target.eventId}?at=${target.occurredAt}&serviceId=${target.serviceId}`
    );

    await expect(page.getByText('アクセス権限がありません')).toBeVisible();
    await expect(page.getByText(target.title)).toHaveCount(0);
  });

  test('ダッシュボードにエラー履歴のカードは出ない', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page.getByRole('heading', { name: 'ユーザー情報' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'エラー履歴を表示' })).toHaveCount(0);
  });

  test('一覧 API は 403 を返す', async ({ request }) => {
    const response = await request.get('/api/errors');

    expect(response.status()).toBe(403);
  });
});
