import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotifyButton from '@/components/notify/NotifyButton';

beforeAll(() => {
  // subscribePush の PushManager 対応チェック用に PushManager をグローバルに用意
  (window as unknown as { PushManager?: unknown }).PushManager = function () {};
});

afterAll(() => {
  delete (window as unknown as { PushManager?: unknown }).PushManager;
});

/** 購読状態の判定が終わって押せるようになるのを待ってから「通知を有効にする」を押す */
async function clickEnable() {
  const button = screen.getByRole('button', { name: '通知を有効にする' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

/** ブラウザに購読がある状態を作る。unsubscribe のモックを返す */
function setupSubscribedBrowser() {
  const unsubscribe = jest.fn().mockResolvedValue(true);
  const subscription = { endpoint: 'https://example.com/push', unsubscribe };
  const registration = {
    pushManager: { getSubscription: jest.fn().mockResolvedValue(subscription) },
  };
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { requestPermission: jest.fn().mockResolvedValue('granted') },
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: jest.fn(), getRegistration: jest.fn().mockResolvedValue(registration) },
  });
  return { unsubscribe, registration };
}

describe('NotifyButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('通知許可後にサブスクリプションを登録できる', async () => {
    const toJSON = jest.fn(() => ({
      endpoint: 'https://example.com/push',
      keys: { p256dh: 'p256dh', auth: 'auth' },
    }));
    const subscription = { toJSON };
    const subscribe = jest.fn().mockResolvedValue(subscription);
    const getSubscription = jest.fn().mockResolvedValue(null);
    const registration = {
      pushManager: {
        getSubscription,
        subscribe,
      },
    };
    const register = jest.fn().mockResolvedValue(registration);
    const getRegistration = jest.fn().mockResolvedValue(null);

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, getRegistration },
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ publicKey: 'public-key' }),
      })
      .mockResolvedValueOnce({
        ok: true,
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await clickEnable();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/notify/vapid-key');
      expect(fetchMock).toHaveBeenCalledWith('/api/notify/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://example.com/push',
          keys: { p256dh: 'p256dh', auth: 'auth' },
        }),
      });
      // usePushSubscription の useEffect で初期状態チェックのため getRegistration を 1 回呼ぶ
      // subscribe 時にも getRegistration が呼ばれるため合計 2 回
      expect(getRegistration).toHaveBeenCalledTimes(2);
      expect(subscribe).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('通知を有効化しました')).toBeInTheDocument();
  });

  it('通知拒否時はエラーメッセージを表示する', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('denied') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: jest.fn(), getRegistration: jest.fn() },
    });

    render(<NotifyButton />);
    await clickEnable();

    expect(
      await screen.findByText('通知が拒否されました。ブラウザ設定から通知を許可してください')
    ).toBeInTheDocument();
  });

  it('ブラウザが投げた英語のメッセージは出さず、既定の文言を出す', async () => {
    const register = jest.fn().mockResolvedValue({
      pushManager: {
        getSubscription: jest.fn().mockResolvedValue(null),
        subscribe: jest
          .fn()
          .mockRejectedValue(new Error('Registration failed - permission denied')),
      },
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, getRegistration: jest.fn().mockResolvedValue(null) },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ publicKey: 'AQAB' }),
    }) as unknown as typeof fetch;

    render(<NotifyButton />);
    await clickEnable();

    expect(await screen.findByText('通知設定中にエラーが発生しました')).toBeInTheDocument();
    expect(screen.queryByText(/Registration failed/)).not.toBeInTheDocument();
  });

  it('通知非対応ブラウザではエラーメッセージを表示する', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: undefined,
    });

    render(<NotifyButton />);
    await clickEnable();

    expect(
      await screen.findByText('このブラウザはプッシュ通知に対応していません')
    ).toBeInTheDocument();
  });

  it('VAPID 公開鍵取得失敗時はエラーメッセージを表示する', async () => {
    const register = jest.fn().mockResolvedValue({
      pushManager: {
        getSubscription: jest.fn().mockResolvedValue(null),
        subscribe: jest.fn(),
      },
    });

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, getRegistration: jest.fn().mockResolvedValue(null) },
    });

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await clickEnable();

    expect(await screen.findByText('VAPID公開鍵の取得に失敗しました')).toBeInTheDocument();
  });

  it('VAPID 公開鍵が空の場合はエラーメッセージを表示する', async () => {
    const register = jest.fn().mockResolvedValue({
      pushManager: {
        getSubscription: jest.fn().mockResolvedValue(null),
        subscribe: jest.fn(),
      },
    });

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, getRegistration: jest.fn().mockResolvedValue(null) },
    });

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ publicKey: '' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await clickEnable();

    expect(await screen.findByText('VAPID公開鍵が空です')).toBeInTheDocument();
  });

  it('購読登録 API 失敗時はエラーメッセージを表示する', async () => {
    const toJSON = jest.fn(() => ({
      endpoint: 'https://example.com/push',
      keys: { p256dh: 'p256dh', auth: 'auth' },
    }));
    const register = jest.fn().mockResolvedValue({
      pushManager: {
        getSubscription: jest.fn().mockResolvedValue({ toJSON }),
        subscribe: jest.fn(),
      },
    });

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, getRegistration: jest.fn().mockResolvedValue(null) },
    });

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await clickEnable();

    expect(await screen.findByText('サブスクリプションの登録に失敗しました')).toBeInTheDocument();
  });

  it('購読登録 API が失敗したら、作ったブラウザの購読を取り消し、再読み込みのあとも「通知を有効にする」を出す', async () => {
    // ブラウザの購読を、作成と取り消しで状態が変わるように持つ
    let current: { endpoint: string; toJSON: () => unknown; unsubscribe: jest.Mock } | null = null;
    const unsubscribe = jest.fn(async () => {
      current = null;
      return true;
    });
    const registration = {
      pushManager: {
        getSubscription: jest.fn(async () => current),
        subscribe: jest.fn(async () => {
          current = {
            endpoint: 'https://example.com/push',
            toJSON: () => ({
              endpoint: 'https://example.com/push',
              keys: { p256dh: 'p256dh', auth: 'auth' },
            }),
            unsubscribe,
          };
          return current;
        }),
      },
    };
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn().mockResolvedValue('granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: jest.fn(),
        getRegistration: jest.fn().mockResolvedValue(registration),
        ready: Promise.resolve(registration),
      },
    });
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ publicKey: 'public-key' }) })
      .mockResolvedValueOnce({ ok: false, status: 400 }) as unknown as typeof fetch;

    const { unmount } = render(<NotifyButton />);
    await clickEnable();

    expect(await screen.findByText('サブスクリプションの登録に失敗しました')).toBeInTheDocument();
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeInTheDocument();

    // 再読み込みに当たる、描画のし直し
    unmount();
    render(<NotifyButton />);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeEnabled()
    );
    expect(screen.queryByText('このブラウザで通知は有効です')).not.toBeInTheDocument();
  });

  it('購読状態の判定中は「通知を有効にする」を無効で表示する', async () => {
    let resolveRegistration: (value: unknown) => void = () => undefined;
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn() },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: jest.fn(),
        getRegistration: jest.fn(
          () =>
            new Promise((resolve) => {
              resolveRegistration = resolve;
            })
        ),
      },
    });

    render(<NotifyButton />);

    expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeDisabled();
    expect(screen.queryByText('このブラウザで通知は有効です')).not.toBeInTheDocument();

    resolveRegistration(null);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeEnabled()
    );
  });

  it('購読していないときは状態文を出さず「通知を有効にする」を出す', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { requestPermission: jest.fn() },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: jest.fn(), getRegistration: jest.fn().mockResolvedValue(null) },
    });

    render(<NotifyButton />);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeEnabled()
    );
    expect(screen.queryByText('このブラウザで通知は有効です')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '通知を無効にする' })).not.toBeInTheDocument();
  });

  it('購読済みのときは状態文と「通知を無効にする」を出す', async () => {
    setupSubscribedBrowser();

    render(<NotifyButton />);

    expect(await screen.findByText('このブラウザで通知は有効です')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '通知を無効にする' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '通知を有効にする' })).not.toBeInTheDocument();
  });

  it('通知を無効にするとサーバーの購読を削除してからブラウザの購読を取り消す', async () => {
    const { unsubscribe } = setupSubscribedBrowser();
    const fetchMock = jest.fn().mockImplementation(async () => {
      // サーバーの削除が済む前にブラウザの購読を取り消していないことを確かめる
      expect(unsubscribe).not.toHaveBeenCalled();
      return { ok: true };
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await userEvent.click(await screen.findByRole('button', { name: '通知を無効にする' }));

    expect(await screen.findByText('通知を無効化しました')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/notify/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://example.com/push' }),
    });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeInTheDocument();
    expect(screen.queryByText('このブラウザで通知は有効です')).not.toBeInTheDocument();
  });

  it('サーバーの削除が失敗したらブラウザの購読を残してエラーを出す', async () => {
    const { unsubscribe } = setupSubscribedBrowser();
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch;

    render(<NotifyButton />);
    await userEvent.click(await screen.findByRole('button', { name: '通知を無効にする' }));

    expect(await screen.findByText('通知の無効化に失敗しました')).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '通知を無効にする' })).toBeInTheDocument();
    expect(screen.getByText('このブラウザで通知は有効です')).toBeInTheDocument();
  });

  it('ネットワークエラーでもブラウザの購読を残してエラーを出す', async () => {
    const { unsubscribe } = setupSubscribedBrowser();
    global.fetch = jest.fn().mockRejectedValue(new Error('network')) as unknown as typeof fetch;

    render(<NotifyButton />);
    await userEvent.click(await screen.findByRole('button', { name: '通知を無効にする' }));

    expect(await screen.findByText('通知の無効化に失敗しました')).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('無効化に失敗したあと、もう一度押すと前の結果を消して再試行できる', async () => {
    const { unsubscribe } = setupSubscribedBrowser();
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    await userEvent.click(await screen.findByRole('button', { name: '通知を無効にする' }));
    expect(await screen.findByText('通知の無効化に失敗しました')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '通知を無効にする' }));

    expect(await screen.findByText('通知を無効化しました')).toBeInTheDocument();
    expect(screen.queryByText('通知の無効化に失敗しました')).not.toBeInTheDocument();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('ブラウザに購読がなければサーバーを呼ばずに無効化を完了する', async () => {
    const { registration } = setupSubscribedBrowser();
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<NotifyButton />);
    const button = await screen.findByRole('button', { name: '通知を無効にする' });
    // 初期判定のあとでブラウザ側の購読が消えた状態にする
    registration.pushManager.getSubscription.mockResolvedValue(null);
    await userEvent.click(button);

    expect(await screen.findByText('通知を無効化しました')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '通知を有効にする' })).toBeInTheDocument();
  });
});
