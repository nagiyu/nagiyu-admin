import { test, expect } from '@playwright/test';

/**
 * ダッシュボードの表示テスト
 *
 * 認証済みユーザーがダッシュボードにアクセスした際、
 * ユーザー情報・認証ステータス・ヘッダー・フッターが正しく表示されることを確認します。
 *
 * Note: SKIP_AUTH_CHECK=true の環境で実行するため、
 * TEST_USER_EMAIL と TEST_USER_ROLES の環境変数を使用します。
 */
test.describe('Dashboard', () => {
  const testUserName = process.env.TEST_USER_NAME || 'Test User';
  const testUserEmail = process.env.TEST_USER_EMAIL || 'test@example.com';

  test.beforeEach(async ({ page }) => {
    // SKIP_AUTH_CHECK=true の環境では認証チェックがスキップされるため、直接アクセスできる
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
  });

  test('ページのタイトルと見出しが表示される', async ({ page }) => {
    await expect(page).toHaveTitle(/Admin Dashboard/);
    await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeVisible();
  });

  test('ユーザー情報カードに名前・メールアドレス・ロールが表示される', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'ユーザー情報' })).toBeVisible();

    await expect(page.getByText('名前:')).toBeVisible();
    await expect(page.getByText(testUserName)).toBeVisible();

    await expect(page.getByText('メールアドレス:')).toBeVisible();
    await expect(page.getByText(testUserEmail)).toBeVisible();

    await expect(page.getByText('ロール:')).toBeVisible();
    // .env.test の TEST_USER_ROLES=admin を前提に、Chip には ID ではなく表示名が出ることを確かめる。
    // 期待値を ROLES から引かないのは、画面に出る文字列そのものを確かめるため
    // (ヘッダーの "Admin" と区別するため、UI ライブラリのクラス名ではなく testid で特定する)
    await expect(page.locator('[data-testid="user-role"]', { hasText: '管理者' })).toBeVisible();
  });

  test('認証ステータスカードに SSO 連携と JWT の有効期限が表示される', async ({ page }) => {
    await expect(page.getByRole('heading', { name: '認証ステータス' })).toBeVisible();
    await expect(
      page.getByText('✓ Auth サービスとの SSO 連携が正常に動作しています')
    ).toBeVisible();

    // JWT の有効期限は JST の "YYYY/MM/DD HH:mm" 形式
    await expect(page.getByText('JWT の有効期限:')).toBeVisible();
    await expect(page.getByText(/JWT の有効期限: \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/)).toBeVisible();
  });

  test('サインアウトの導線がヘッダーのアカウントメニューにある', async ({ page }) => {
    await page.getByRole('button', { name: 'アカウントメニュー' }).click();
    await expect(page.getByRole('menuitem', { name: 'ログアウト' })).toBeVisible();
  });

  test('admin ロールでは通知設定とエラー履歴のカードが表示される', async ({ page }) => {
    // ロールから権限フラグへの配線が通っていることを代表例 1 本で確かめる。
    // 否定側 (権限の無いロール) は error-history-access.spec.ts、ロールの網羅は単体テストで確かめる
    await expect(page.getByRole('heading', { name: '通知設定' })).toBeVisible();
    await expect(page.getByRole('button', { name: '通知を有効にする' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'エラー履歴' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'エラー履歴を表示' })).toBeVisible();
  });

  test('ヘッダーに Admin のタイトルが表示される', async ({ page }) => {
    await expect(page.getByRole('link', { name: /Admin/ })).toBeVisible();
  });

  test('フッターにバージョンが表示される', async ({ page }) => {
    await expect(page.getByText(/v\d+\.\d+\.\d+/)).toBeVisible();
  });

  for (const viewport of [
    { name: 'モバイル (375px)', width: 375, height: 667 },
    { name: 'PC (1280px)', width: 1280, height: 720 },
  ]) {
    test(`${viewport.name} の幅でも主要な要素が表示される`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'ユーザー情報' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '認証ステータス' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'アカウントメニュー' })).toBeVisible();
    });
  }
});
