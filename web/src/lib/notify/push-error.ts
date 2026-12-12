import { PUSH_ERROR_MESSAGES } from '@nagiyu/browser';

const KNOWN_PUSH_ERROR_MESSAGES: readonly string[] = Object.values(PUSH_ERROR_MESSAGES);

/**
 * 購読の手続きが投げた例外のメッセージが、画面に出してよい既知のものか。
 *
 * ブラウザが投げる英語のメッセージ (`Registration failed - permission denied` など) を
 * そのまま出さないため、手続きが自分で決めた日本語のメッセージだけを通す。
 */
export function isKnownPushErrorMessage(error: unknown): error is Error {
  return error instanceof Error && KNOWN_PUSH_ERROR_MESSAGES.includes(error.message);
}
