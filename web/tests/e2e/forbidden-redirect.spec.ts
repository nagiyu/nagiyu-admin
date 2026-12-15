import { test, expect } from '@playwright/test';

/**
 * 権限の無いロールのページへのアクセス
 *
 * SKIP_AUTH_CHECK=true でも、プロキシは x-test-user-roles のロールで users:read を判定する。
 */
test.describe('権限の無いロールのリダイレクト', () => {
  test.use({ extraHTTPHeaders: { 'x-test-user-roles': 'stock-viewer' } });

  test('users:read を持たないロールで /dashboard を開くと /forbidden へリダイレクトされる', async ({
    page,
  }) => {
    await page.goto('/dashboard?tab=1');

    await expect(page).toHaveURL(/\/forbidden\?/);
    const url = new URL(page.url());
    expect(url.pathname).toBe('/forbidden');
    expect(url.searchParams.get('from')).toBe('/dashboard?tab=1');
  });
});
