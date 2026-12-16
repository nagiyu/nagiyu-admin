import type { Page, Request } from '@playwright/test';

/** モックの購読の endpoint。登録 API は許可リストにあるホストだけを受けるため、FCM の形にする */
export const MOCK_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/e2e-mock-subscription';

const SUBSCRIPTION_KEY = 'e2e-push-subscription';
const PERMISSION_KEY = 'e2e-push-permission';

/**
 * ブラウザの Push の部品を差し替える。
 *
 * ヘッドレスのブラウザは通知の許可ダイアログを出せず、Push の購読もできない。
 * chromium-mobile は Service Worker を無効にしているため、`navigator.serviceWorker` も
 * 差し替える (登録済みの Service Worker に依存する処理を、同じ形で通すため)。
 * 購読と許可の状態は sessionStorage に持たせ、再読み込みしても残るようにする。
 *
 * @param answer 許可の確認に対するブラウザの答え。`denied` なら購読できない
 */
export async function mockPush(page: Page, answer: 'granted' | 'denied'): Promise<void> {
  await page.addInitScript(
    ({ answer, endpoint, subscriptionKey, permissionKey }) => {
      const read = (key: string) => window.sessionStorage.getItem(key);

      const subscription = {
        endpoint,
        async unsubscribe() {
          window.sessionStorage.removeItem(subscriptionKey);
          return true;
        },
        toJSON() {
          return { endpoint, keys: { p256dh: 'e2e-p256dh', auth: 'e2e-auth' } };
        },
      };
      const registration = {
        pushManager: {
          getSubscription: async () => (read(subscriptionKey) ? subscription : null),
          subscribe: async () => {
            window.sessionStorage.setItem(subscriptionKey, '1');
            return subscription;
          },
          permissionState: async () => read(permissionKey) ?? 'prompt',
        },
      };

      if (!('PushManager' in window)) {
        Object.defineProperty(window, 'PushManager', {
          value: function PushManager() {},
          configurable: true,
        });
      }
      // Playwright の WebKit は Notification を持たない。無いまま差し替えると例外で以降のモックが止まるため、器を置く
      if (typeof window.Notification === 'undefined') {
        Object.defineProperty(window, 'Notification', {
          value: function Notification() {},
          configurable: true,
          writable: true,
        });
      }
      Object.defineProperty(window.Notification, 'permission', {
        get: () => read(permissionKey) ?? 'default',
        configurable: true,
      });
      Object.defineProperty(window.Notification, 'requestPermission', {
        value: async () => {
          window.sessionStorage.setItem(permissionKey, answer);
          return answer;
        },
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
    },
    {
      answer,
      endpoint: MOCK_ENDPOINT,
      subscriptionKey: SUBSCRIPTION_KEY,
      permissionKey: PERMISSION_KEY,
    }
  );
}

export interface SubscribeRoute {
  /** ブラウザから送られた登録 (POST) のリクエスト */
  posts: Request[];
  /** ブラウザから送られた削除 (DELETE) のリクエスト */
  deletes: Request[];
}

/**
 * 購読の登録・削除 API の応答を、ブラウザから見て指定の状態にする。
 *
 * サーバーへは届けない。登録・削除は通知用のテーブルへの書き込みになり、
 * テストが外へ書き込まない前提 (全デバイスが同じ偽の DynamoDB を共有する) を崩すため。
 * 500 もここで作り、サーバー側を失敗させない (失敗すると errors テーブルに事象が書かれて件数が変わる)。
 */
export async function routeSubscribe(
  page: Page,
  status: { post?: number; delete?: number } = {}
): Promise<SubscribeRoute> {
  const recorded: SubscribeRoute = { posts: [], deletes: [] };
  await page.route('**/api/notify/subscribe', (route) => {
    const request = route.request();
    const isDelete = request.method() === 'DELETE';
    (isDelete ? recorded.deletes : recorded.posts).push(request);
    const code = (isDelete ? status.delete : status.post) ?? 200;
    return route.fulfill({
      status: code,
      contentType: 'application/json',
      body: JSON.stringify(
        code === 200
          ? { success: true }
          : { error: 'INTERNAL_ERROR', message: 'サブスクリプション処理に失敗しました' }
      ),
    });
  });
  return recorded;
}
