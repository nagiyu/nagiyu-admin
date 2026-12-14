'use client';

import { useState } from 'react';
import { Alert, Typography } from '@mui/material';
import { Button } from '@nagiyu/ui';
import { getPushSubscription, unsubscribePush } from '@nagiyu/browser';
import { usePushSubscription } from '@nagiyu/react';
import { isKnownPushErrorMessage } from '@/lib/notify/push-error';

const SUBSCRIBE_ENDPOINT = '/api/notify/subscribe';

const ERROR_MESSAGES = {
  UNKNOWN: '通知設定中にエラーが発生しました',
  UNSUBSCRIBE_FAILED: '通知の無効化に失敗しました',
} as const;

const SUCCESS_MESSAGE = '通知を有効化しました';
const UNSUBSCRIBE_SUCCESS_MESSAGE = '通知を無効化しました';
const SUBSCRIBED_STATUS_MESSAGE = 'このブラウザで通知は有効です';

export default function NotifyButton() {
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [disabling, setDisabling] = useState(false);

  const { ready, subscribed, loading, subscribe, unsubscribe } = usePushSubscription({
    vapidPublicKeyEndpoint: '/api/notify/vapid-key',
    subscribeEndpoint: SUBSCRIBE_ENDPOINT,
    bodyShape: 'raw',
    swPath: '/sw-push.js',
  });

  const handleEnableNotification = async () => {
    setMessage(null);
    setIsError(false);
    try {
      await subscribe();
      setMessage(SUCCESS_MESSAGE);
    } catch (error) {
      // サーバーへの登録が失敗しても、ブラウザ側には購読が残る。残すと、再読み込みのあとに
      // 「有効」と出て、もう一度押すボタンが出なくなるため、ブラウザの購読を取り消す。
      // 取り消しの失敗は、元の失敗の表示を優先して握りつぶす。
      await unsubscribePush().catch(() => undefined);
      setIsError(true);
      setMessage(isKnownPushErrorMessage(error) ? error.message : ERROR_MESSAGES.UNKNOWN);
    }
  };

  const handleDisableNotification = async () => {
    setMessage(null);
    setIsError(false);
    setDisabling(true);
    try {
      // サーバーの削除を先に行う。サーバーが失敗したときにブラウザの購読を残し、
      // 画面からもう一度消し直せるようにするため。
      const subscription = await getPushSubscription();
      if (subscription) {
        const response = await fetch(SUBSCRIBE_ENDPOINT, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        if (!response.ok) {
          throw new Error(ERROR_MESSAGES.UNSUBSCRIBE_FAILED);
        }
      }
      await unsubscribe();
      setMessage(UNSUBSCRIBE_SUCCESS_MESSAGE);
    } catch {
      setIsError(true);
      setMessage(ERROR_MESSAGES.UNSUBSCRIBE_FAILED);
    } finally {
      setDisabling(false);
    }
  };

  return (
    <>
      {subscribed && <Typography sx={{ mb: 2 }}>{SUBSCRIBED_STATUS_MESSAGE}</Typography>}
      {subscribed ? (
        <Button variant="solid" onClick={handleDisableNotification} loading={loading || disabling}>
          通知を無効にする
        </Button>
      ) : (
        <Button
          variant="solid"
          onClick={handleEnableNotification}
          loading={loading}
          disabled={!ready}
        >
          通知を有効にする
        </Button>
      )}
      {message && (
        <Alert severity={isError ? 'error' : 'success'} sx={{ mt: 2 }}>
          {message}
        </Alert>
      )}
    </>
  );
}
