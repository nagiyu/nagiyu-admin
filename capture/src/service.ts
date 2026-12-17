import type { Page } from '@playwright/test';
import type { Scenario, ServiceCapture } from './types';
import {
  BROKEN_EVENT,
  DETAIL_EVENT,
  ERROR_EVENTS_TABLE,
  FAKE_DDB_PORT,
  FAKE_DDB_URL,
  LIST_EVENTS,
  MANY_EVENTS,
  seedErrorEvents,
} from './admin-data';

/**
 * admin の撮影の定義。`run.ts` はこれだけを読む。画面ごとに、カードで紹介する状態を撮る。
 * 状態を足したら、カードの「画面の見た目」にも同じ名前で足す。
 *
 * admin はインメモリ DB の切り替えを持たず、エラー履歴は DynamoDB から読む。
 * そのため偽の DynamoDB を補助のプロセスとして起動し、シナリオから履歴を投入する。
 * 履歴の時刻は固定で、一覧の期間は `period=all` で絞らずに表示する。
 */

/** 偽の DynamoDB のスクリプト (リポジトリルートからのパス) */
const FAKE_DDB_SCRIPT = 'capture/fake-aws/admin-fake-ddb.js';

/** 通知の権限 (`notifications:write`) も履歴の権限 (`errors:read`) も持たないロール */
const NO_PERMISSION_ROLES = ['user-manager'];
/** 公開されている Web Push のサンプル用の公開鍵。形式が正しければ値は何でもよい */
const SAMPLE_VAPID_PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

const detailPath = (event: { eventId: string; serviceId: string; occurredAt: number }): string =>
  `/errors/${event.eventId}?at=${event.occurredAt}&serviceId=${event.serviceId}`;

/** 描画が落ち着くまで待つ。待つ対象のテキストを明示する */
async function ready(page: Page, text: string): Promise<void> {
  await page.getByText(text, { exact: false }).first().waitFor();
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
}

/**
 * ブラウザの Push 購読の部品を差し替える。
 * ヘッドレスの Chromium は通知の許可ダイアログを出せず、Service Worker も使えないため。
 * 購読は `subscribe` で作られ、`unsubscribe` で消える (実際の PushManager と同じ)。
 */
async function mockPush(
  page: Page,
  permission: 'granted' | 'denied' | 'unsupported'
): Promise<void> {
  await page.addInitScript((mode: string) => {
    if (mode === 'unsupported') {
      delete (window as unknown as { PushManager?: unknown }).PushManager;
      return;
    }
    let current: unknown = null;
    const subscription = {
      endpoint: 'https://push.example.com/send/capture',
      async unsubscribe() {
        current = null;
        return true;
      },
      toJSON() {
        return {
          endpoint: this.endpoint,
          keys: { p256dh: 'p256dh-capture', auth: 'auth-capture' },
        };
      },
    };
    const registration = {
      pushManager: {
        getSubscription: async () => current,
        subscribe: async () => {
          current = subscription;
          return subscription;
        },
      },
    };
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    });
    Object.defineProperty(window.Notification, 'requestPermission', {
      value: async () => mode,
      configurable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: async () => registration,
        register: async () => registration,
        ready: Promise.resolve(registration),
      },
      configurable: true,
    });
  }, permission);
  await page.route('**/api/notify/vapid-key', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ publicKey: SAMPLE_VAPID_PUBLIC_KEY }),
    })
  );
}

/** 撮影の時刻。ブラウザの時計の開始時刻と、ダッシュボードの JWT の有効期限の基準に使う */
const FIXED_TIME = '2026-02-28T01:30:00Z';
/** テスト用セッションの有効期限の長さ。`@nagiyu/nextjs` のテスト用セッション (`SKIP_AUTH_CHECK=true`) と同じ 30 日 */
const TEST_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** ダッシュボードの JWT の有効期限の文言の前置き */
const SESSION_EXPIRY_LABEL = 'JWT の有効期限: ';

/** 撮影の時刻を起点にしたテスト用セッションの有効期限を、画面と同じ JST の "YYYY/MM/DD HH:mm" にする */
function fixedSessionExpiry(): string {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(new Date(FIXED_TIME).getTime() + TEST_SESSION_TTL_MS));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}/${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}

/**
 * ダッシュボードの JWT の有効期限を、撮影の時刻から決まる値に書き換える。
 * 期限はサーバーが実時刻から作るため (ブラウザの時計の固定は届かない)、そのままでは撮るたびに変わる。
 */
async function fixSessionExpiry(page: Page): Promise<void> {
  const expiry = page.getByText(SESSION_EXPIRY_LABEL, { exact: false });
  await expiry.evaluate(
    (el, text) => {
      el.textContent = text;
    },
    `${SESSION_EXPIRY_LABEL}${fixedSessionExpiry()}`
  );
}

const dashboard: Scenario = {
  screen: 'dashboard',
  async run(ctx) {
    const enable = (page: Page) => page.getByRole('button', { name: '通知を有効にする' });

    // 通常表示 (admin ロール: 通知設定とエラー履歴のカードが出る)
    let page = await ctx.freshPage();
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await fixSessionExpiry(page);
    await ctx.shot('default');

    // 通知の権限・履歴の権限がないロール
    page = await ctx.freshPage({ roles: NO_PERMISSION_ROLES });
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await fixSessionExpiry(page);
    await ctx.shot('no-permission');

    // 通知を有効にできた
    page = await ctx.freshPage();
    await mockPush(page, 'granted');
    await page.route('**/api/notify/subscribe', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, subscriptionId: 'sub-capture' }),
      })
    );
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await enable(page).click();
    await page.getByText('通知を有効化しました').waitFor();
    await page.getByRole('button', { name: '通知を無効にする' }).waitFor();
    await fixSessionExpiry(page);
    await ctx.shot('notify-enabled');

    // 通知を無効にできた (有効にしたあと、続けて無効にする)
    await page.route('**/api/notify/subscribe', (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, deletedCount: 1 }),
          })
        : route.fallback()
    );
    await page.getByRole('button', { name: '通知を無効にする' }).click();
    await page.getByText('通知を無効化しました').waitFor();
    await enable(page).waitFor();
    await fixSessionExpiry(page);
    await ctx.shot('notify-disabled');

    // ブラウザで通知を拒否した
    page = await ctx.freshPage();
    await mockPush(page, 'denied');
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await enable(page).click();
    await page.getByText('通知が拒否されました').waitFor();
    await fixSessionExpiry(page);
    await ctx.shot('notify-denied');

    // ブラウザが Push に対応していない
    page = await ctx.freshPage();
    await mockPush(page, 'unsupported');
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await enable(page).click();
    await page.getByText('このブラウザはプッシュ通知に対応していません').waitFor();
    await fixSessionExpiry(page);
    await ctx.shot('notify-unsupported');

    // 購読の登録 API が失敗した
    page = await ctx.freshPage();
    await mockPush(page, 'granted');
    await page.route('**/api/notify/subscribe', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'INTERNAL_ERROR',
          message: 'サブスクリプション処理に失敗しました',
        }),
      })
    );
    await page.goto('/dashboard');
    await ready(page, 'ユーザー情報');
    await enable(page).click();
    await page.getByText('サブスクリプションの登録に失敗しました').waitFor();
    await fixSessionExpiry(page);
    await ctx.shot('notify-failed');
  },
};

const errors: Scenario = {
  screen: 'errors',
  async run(ctx) {
    await seedErrorEvents(LIST_EVENTS);

    // 既定の期間 (直近 24 時間) に履歴がない
    let page = await ctx.freshPage();
    await page.goto('/errors');
    await ready(page, 'エラー履歴がありません');
    await ctx.shot('empty');

    // 通常表示 (期間は指定なし)
    page = await ctx.freshPage();
    await page.goto('/errors?period=all');
    await ready(page, '勉強バッチ: 致命的エラー');
    await ctx.shot('default');

    // サービス ID で絞り込んだ
    page = await ctx.freshPage();
    await page.goto('/errors?serviceId=livetalk-batch&period=all');
    await ready(page, 'livetalk-batch-acquire-errors-dev (ALARM)');
    await ctx.shot('filtered');

    // 権限がない
    page = await ctx.freshPage({ roles: NO_PERMISSION_ROLES });
    await page.goto('/errors');
    await ready(page, 'アクセス権限がありません');
    await ctx.shot('access-denied');

    // 履歴が 1 ページに収まらない (50 件を超える): 末尾の「次のページ」を写す
    await seedErrorEvents(MANY_EVENTS);
    page = await ctx.freshPage();
    await page.goto('/errors?period=all');
    await ready(page, '次のページ');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await ctx.shot('next-page', { viewportOnly: true });

    // 履歴に解釈できない項目がある (読めた分を一覧に出し、読めない項目は警告にまとめる)
    await seedErrorEvents([...LIST_EVENTS, BROKEN_EVENT]);
    page = await ctx.freshPage();
    await page.goto('/errors?period=all');
    await ready(page, '読めない記録が 1 件あります');
    await ctx.shot('unreadable');
  },
};

const errorDetail: Scenario = {
  screen: 'error-detail',
  async run(ctx) {
    await seedErrorEvents(LIST_EVENTS);

    // 通常表示 (CloudWatch Alarm 由来。コンテキストは JSON を整形して出す)
    let page = await ctx.freshPage();
    await page.goto(detailPath(DETAIL_EVENT));
    await ready(page, 'コンテキスト');
    await ctx.shot('default');

    // 指定した履歴がない
    page = await ctx.freshPage();
    await page.goto(
      `/errors/00000000-0000-4000-8000-000000000000?at=${DETAIL_EVENT.occurredAt}&serviceId=${DETAIL_EVENT.serviceId}`
    );
    await ready(page, 'ページが見つかりません');
    await ctx.shot('not-found');

    // 権限がない
    page = await ctx.freshPage({ roles: NO_PERMISSION_ROLES });
    await page.goto(detailPath(DETAIL_EVENT));
    await ready(page, 'アクセス権限がありません');
    await ctx.shot('access-denied');
  },
};

const forbidden: Scenario = {
  screen: 'forbidden',
  async run(ctx) {
    // 通常表示 (権限がない利用者がダッシュボードから飛ばされた)
    const page = await ctx.freshPage({ roles: [] });
    await page.goto('/forbidden?from=%2Fdashboard');
    await ready(page, 'アクセス権限がありません');
    await ctx.shot('default');
  },
};

export const service: ServiceCapture = {
  service: 'admin',
  // 要件はスマホファーストで、デスクトップ (1920x1080 基準) とタブレットにも対応する
  devices: ['mobile', 'desktop'],
  server: {
    cwd: 'web',
    build: ['npm', 'run', 'build'],
    command: ['npm', 'run', 'start', '--'],
    port: 3200,
    healthPath: '/api/health',
    envFile: 'web/.env.test',
    requiredBuilds: ['core/dist'],
    // 履歴の置き場所を、実際の AWS ではなく偽の DynamoDB に向ける。鍵はダミー
    extraEnv: {
      AWS_ENDPOINT_URL_DYNAMODB: FAKE_DDB_URL,
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'capture',
      AWS_SECRET_ACCESS_KEY: 'capture',
      AWS_SESSION_TOKEN: '',
      AWS_PROFILE: '',
      ERROR_EVENTS_TABLE_NAME: ERROR_EVENTS_TABLE,
      DYNAMODB_TABLE_NAME: 'admin-capture',
      APP_URL: 'http://localhost:3200',
    },
    companions: [
      {
        command: ['node', FAKE_DDB_SCRIPT],
        env: { FAKE_DDB_PORT: String(FAKE_DDB_PORT) },
        healthUrl: `${FAKE_DDB_URL}/__dump`,
        requiredFiles: [FAKE_DDB_SCRIPT],
      },
    ],
  },
  defaultRoles: ['admin'],
  fixedTime: FIXED_TIME,
  scenarios: [dashboard, errors, errorDetail, forbidden],
};
