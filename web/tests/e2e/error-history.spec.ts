import { test, expect, type Page } from '@playwright/test';
import { PAGE_SIZE, SEED_COUNT, SEED_EVENTS, SEED_SERVICE_IDS, eventTitle } from './support/seed';

/**
 * エラー履歴の一覧と詳細の表示。
 * 履歴は globalSetup が偽の DynamoDB に入れた固定の 120 件で、一覧の期間の既定 (24 時間) では
 * 固定の時刻が範囲外になるため、`period=all` で開く。
 */

const LIST_PATH = '/errors?period=all';

/** 一覧に出ている行のタイトル (太字の行) を、表の並び順で返す */
async function readTitles(page: Page): Promise<string[]> {
  const cells = page.locator('tbody tr td:nth-child(4) > div');
  return (await cells.allTextContents()).map((text) => text.trim());
}

test.describe('エラー履歴の一覧', () => {
  test('新しい順に 1 ページ分が表示され、次のページへのリンクがある', async ({ page }) => {
    await page.goto(LIST_PATH);

    await expect(page.getByRole('heading', { name: 'エラー履歴', level: 1 })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(PAGE_SIZE);

    const titles = await readTitles(page);
    expect(titles[0]).toBe(eventTitle(0));
    expect(titles[PAGE_SIZE - 1]).toBe(eventTitle(PAGE_SIZE - 1));

    // 先頭の行: 時刻 (JST) / サービス / 重大度 / 概要
    const first = page.locator('tbody tr').first();
    await expect(first).toContainText('2026/02/28 10:00:00');
    await expect(first).toContainText(SEED_EVENTS[0].serviceId);
    await expect(first).toContainText(SEED_EVENTS[0].severity);
    await expect(first).toContainText('E2E メッセージ 0');

    await expect(page.getByRole('link', { name: '次のページ' })).toBeVisible();
  });

  test('サービス ID で絞り込める', async ({ page }) => {
    await page.goto(LIST_PATH);

    await page.getByLabel('サービス ID').fill('e2e-beta');
    await page.getByRole('button', { name: '絞り込み' }).click();

    await expect(page).toHaveURL(/serviceId=e2e-beta/);
    await expect(page.locator('tbody tr').first()).toContainText('e2e-beta');
    const rows = await page.locator('tbody tr').count();
    expect(rows).toBeGreaterThan(0);
    for (const other of SEED_SERVICE_IDS.filter((id) => id !== 'e2e-beta')) {
      await expect(page.locator('tbody').getByText(other, { exact: true })).toHaveCount(0);
    }
  });

  test('既定の期間 (直近 24 時間) では、固定の時刻の履歴は出ない', async ({ page }) => {
    await page.goto('/errors');

    await expect(page.getByText('エラー履歴がありません')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(0);
  });

  test('ページ送りで全件を重複なく辿れる', async ({ page }) => {
    await page.goto(LIST_PATH);

    const seen: string[] = [];
    let pages = 0;
    for (;;) {
      pages += 1;
      seen.push(...(await readTitles(page)));

      const next = page.getByRole('link', { name: '次のページ' });
      if ((await next.count()) === 0) break;
      await next.click();
      await expect(page).toHaveURL(/cursor=/);
      // 遷移前の先頭の行と入れ替わるまで待つ
      await expect(page.locator('tbody tr').first()).not.toContainText(
        seen[seen.length - PAGE_SIZE]
      );
      expect(pages).toBeLessThan(10);
    }

    expect(pages).toBe(Math.ceil(SEED_COUNT / PAGE_SIZE));
    expect(seen).toHaveLength(SEED_COUNT);
    expect(new Set(seen).size).toBe(SEED_COUNT);
    // 新しい順を保ったまま、全件を辿れる
    expect(seen).toEqual(SEED_EVENTS.map((event) => event.title));
  });
});

test.describe('エラー履歴の詳細', () => {
  test('一覧の「詳細」から詳細へ行け、メタ情報・本文・コンテキストが表示される', async ({
    page,
  }) => {
    const target = SEED_EVENTS[3];
    await page.goto(LIST_PATH);

    // 広い画面は表の行の「詳細」、狭い画面は縦積みのカードそのものが詳細へのリンクになる。
    // 隠れているほうのリンクはロールで引けないので、見えているほうだけが当たる
    const tableLink = page
      .locator('tbody tr', { hasText: target.title })
      .getByRole('link', { name: '詳細' });
    const cardLink = page
      .locator('ul[aria-label="エラー履歴"] > li', { hasText: target.title })
      .getByRole('link');
    await tableLink.or(cardLink).click();

    await expect(page).toHaveURL(new RegExp(`/errors/${target.eventId}\\?`));
    await expect(page.getByRole('heading', { name: target.title, level: 1 })).toBeVisible();
    await expect(page.getByText(target.severity, { exact: true }).first()).toBeVisible();

    // メタ情報
    await expect(page.getByRole('heading', { name: 'メタ情報' })).toBeVisible();
    await expect(page.getByText(target.eventId, { exact: true })).toBeVisible();
    await expect(page.getByText(target.serviceId, { exact: true })).toBeVisible();
    await expect(page.getByText('application', { exact: true })).toBeVisible();
    await expect(page.getByText('2026/02/28 09:30:00')).toBeVisible();
    await expect(page.getByText('2026-02-28T00:30:00.000Z')).toBeVisible();

    // 本文は改行を保って出る
    await expect(page.getByRole('heading', { name: '本文' })).toBeVisible();
    await expect(page.locator('pre').first()).toHaveText('E2E メッセージ 3\n2 行目 3');

    // コンテキストは JSON を整形して出る
    await expect(page.getByRole('heading', { name: 'コンテキスト' })).toBeVisible();
    await expect(page.locator('pre').nth(1)).toContainText('"index": 3');
    await expect(page.locator('pre').nth(1)).toContainText('"values": [');
  });

  test('「エラー履歴に戻る」で一覧へ戻れる', async ({ page }) => {
    const target = SEED_EVENTS[0];
    await page.goto(
      `/errors/${target.eventId}?at=${target.occurredAt}&serviceId=${target.serviceId}`
    );

    await page.getByRole('link', { name: '← エラー履歴に戻る' }).click();

    await expect(page).toHaveURL(/\/errors$/);
    await expect(page.getByRole('heading', { name: 'エラー履歴', level: 1 })).toBeVisible();
  });

  test('存在しない履歴は 404 画面になる', async ({ page }) => {
    const target = SEED_EVENTS[0];
    const response = await page.goto(
      `/errors/no-such-event?at=${target.occurredAt}&serviceId=${target.serviceId}`
    );

    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { level: 1, name: 'ページが見つかりません' })
    ).toBeVisible();
  });
});
