import { test, expect } from '@playwright/test';
import { PAGE_SIZE, SEED_COUNT, SEED_EVENTS } from './support/seed';

/**
 * 一覧 API /api/errors の入力の検証。
 * 誤った入力は 400 で返り、サーバーの失敗 (500) にはならない。500 になると、同じ errors
 * テーブルに serviceId=admin の事象が書かれて件数が変わるため、各テストで 400 であることを確かめる。
 */
test.describe('GET /api/errors', () => {
  test('既定では 1 ページ分を新しい順に返し、続きの lastKey を持つ', async ({ request }) => {
    const response = await request.get('/api/errors');

    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.items).toHaveLength(PAGE_SIZE);
    expect(body.items[0].eventId).toBe(SEED_EVENTS[0].eventId);
    expect(body.pagination.count).toBe(PAGE_SIZE);
    expect(typeof body.pagination.lastKey).toBe('string');
    expect(body.unreadable).toEqual([]);
  });

  test('lastKey で続きを辿ると、全件を重複なく取れる', async ({ request }) => {
    const ids: string[] = [];
    let lastKey: string | undefined;
    for (let i = 0; i < 10; i += 1) {
      const url = lastKey
        ? `/api/errors?limit=100&lastKey=${encodeURIComponent(lastKey)}`
        : '/api/errors?limit=100';
      const body = await (await request.get(url)).json();
      ids.push(...body.items.map((item: { eventId: string }) => item.eventId));
      lastKey = body.pagination.lastKey;
      if (!lastKey) break;
    }

    expect(ids).toHaveLength(SEED_COUNT);
    expect(new Set(ids).size).toBe(SEED_COUNT);
  });

  test('from が to より後だと 400 になる', async ({ request }) => {
    const response = await request.get(
      '/api/errors?from=2026-02-28T00:00:00.000Z&to=2026-02-27T00:00:00.000Z'
    );

    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBe('INVALID_REQUEST');
  });

  test('from が日時として解釈できないと 400 になる', async ({ request }) => {
    const response = await request.get('/api/errors?from=not-a-date');

    expect(response.status()).toBe(400);
  });

  test('壊れた lastKey は 400 になる', async ({ request }) => {
    const response = await request.get('/api/errors?lastKey=broken-cursor');

    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBe('INVALID_REQUEST');
  });

  for (const limit of ['0', '101', '-1', 'abc']) {
    test(`limit=${limit} は範囲外として 400 になる`, async ({ request }) => {
      const response = await request.get(`/api/errors?limit=${limit}`);

      expect(response.status()).toBe(400);
    });
  }
});
