import { test, expect, type Page } from '@playwright/test';
import { MOCK_ENDPOINT, mockPush, routeSubscribe } from './support/push-mock';

/**
 * 通知 (Push) の有効化と無効化。
 * ブラウザの Push はヘッドレスでは使えないため、購読と許可の確認はモックに置き換える。
 * VAPID 公開鍵の取得 API は、サーバーの本物を使う。
 */
test.describe('通知設定', () => {
  const enableButton = (page: Page) => page.getByRole('button', { name: '通知を有効にする' });
  const disableButton = (page: Page) => page.getByRole('button', { name: '通知を無効にする' });

  test('有効にすると再読み込みしても残り、無効にすると戻る', async ({ page }) => {
    await mockPush(page, 'granted');
    const subscribe = await routeSubscribe(page);
    await page.goto('/dashboard');

    await enableButton(page).click();
    await expect(page.getByText('通知を有効化しました')).toBeVisible();
    await expect(disableButton(page)).toBeVisible();
    await expect(page.getByText('このブラウザで通知は有効です')).toBeVisible();

    // サーバーへは、許可リストにあるホストの endpoint と、鍵が送られる
    expect(subscribe.posts).toHaveLength(1);
    expect(subscribe.posts[0].postDataJSON()).toEqual({
      endpoint: MOCK_ENDPOINT,
      keys: { p256dh: 'e2e-p256dh', auth: 'e2e-auth' },
    });

    // 再読み込みしても、購読は残っていて有効のまま
    await page.reload();
    await expect(disableButton(page)).toBeVisible();
    await expect(page.getByText('このブラウザで通知は有効です')).toBeVisible();
    await expect(enableButton(page)).toHaveCount(0);

    await disableButton(page).click();
    await expect(page.getByText('通知を無効化しました')).toBeVisible();
    await expect(enableButton(page)).toBeVisible();
    await expect(page.getByText('このブラウザで通知は有効です')).toHaveCount(0);

    // 削除は、購読していた endpoint を指す
    expect(subscribe.deletes).toHaveLength(1);
    expect(subscribe.deletes[0].postDataJSON()).toEqual({ endpoint: MOCK_ENDPOINT });

    // 再読み込みしても、無効のまま
    await page.reload();
    await expect(enableButton(page)).toBeVisible();
    await expect(disableButton(page)).toHaveCount(0);
  });

  test('ブラウザが通知を拒否すると、エラーを出して有効にならない', async ({ page }) => {
    await mockPush(page, 'denied');
    const subscribe = await routeSubscribe(page);
    await page.goto('/dashboard');

    await enableButton(page).click();

    await expect(page.getByText('通知が拒否されました', { exact: false })).toBeVisible();
    await expect(enableButton(page)).toBeVisible();
    await expect(disableButton(page)).toHaveCount(0);
    expect(subscribe.posts).toHaveLength(0);
  });

  test('登録 API が 500 のとき、エラーを出して有効にならない', async ({ page }) => {
    await mockPush(page, 'granted');
    const subscribe = await routeSubscribe(page, { post: 500 });
    await page.goto('/dashboard');

    await enableButton(page).click();

    await expect(page.getByText('サブスクリプションの登録に失敗しました')).toBeVisible();
    await expect(page.getByText('通知を有効化しました')).toHaveCount(0);
    await expect(enableButton(page)).toBeVisible();
    expect(subscribe.posts).toHaveLength(1);
  });

  test('削除 API が 500 のとき、エラーを出して有効のまま残り、やり直せる', async ({ page }) => {
    await mockPush(page, 'granted');
    const subscribe = await routeSubscribe(page, { delete: 500 });
    await page.goto('/dashboard');
    await enableButton(page).click();
    await expect(disableButton(page)).toBeVisible();

    await disableButton(page).click();

    await expect(page.getByText('通知の無効化に失敗しました')).toBeVisible();
    // サーバーの削除に失敗したら、ブラウザの購読は消さない (画面から消し直せるように)
    await expect(disableButton(page)).toBeVisible();
    await expect(page.getByText('このブラウザで通知は有効です')).toBeVisible();
    expect(subscribe.deletes).toHaveLength(1);

    // 削除が通るようになれば、無効にできる
    await page.unroute('**/api/notify/subscribe');
    await routeSubscribe(page);
    await disableButton(page).click();
    await expect(page.getByText('通知を無効化しました')).toBeVisible();
    await expect(enableButton(page)).toBeVisible();
  });
});
