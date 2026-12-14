/**
 * 購読の失敗メッセージの判定の単体テスト
 */
import { PUSH_ERROR_MESSAGES } from '@nagiyu/browser';
import { isKnownPushErrorMessage } from '@/lib/notify/push-error';

describe('isKnownPushErrorMessage', () => {
  it.each(Object.values(PUSH_ERROR_MESSAGES))('既知のメッセージ (%s) は true', (message) => {
    expect(isKnownPushErrorMessage(new Error(message))).toBe(true);
  });

  it('ブラウザの英語のメッセージは false', () => {
    expect(isKnownPushErrorMessage(new Error('Registration failed - permission denied'))).toBe(
      false
    );
  });

  it('Error でない値は false', () => {
    expect(isKnownPushErrorMessage(PUSH_ERROR_MESSAGES.UNSUPPORTED)).toBe(false);
    expect(isKnownPushErrorMessage(null)).toBe(false);
  });
});
