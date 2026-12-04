import { formatJstDateTime } from '@nagiyu/common';
import type { UnreadableErrorEvent } from '@nagiyu/admin-core';

const UNKNOWN_LABEL = '不明';

/**
 * 読めなかった記録の件数を伝える警告文。
 */
export function buildUnreadableMessage(count: number): string {
  return `読めない記録が ${count} 件あります。一覧には出していません。`;
}

/**
 * 読めなかった記録 1 件の説明。キーから取れなかった項目は「不明」にする。
 */
export function formatUnreadableDetail(record: UnreadableErrorEvent): string {
  const occurredAt =
    record.occurredAt === undefined
      ? UNKNOWN_LABEL
      : formatJstDateTime(record.occurredAt, { seconds: true });
  return [
    `サービス: ${record.serviceId ?? UNKNOWN_LABEL}`,
    `発生時刻: ${occurredAt}`,
    `ID: ${record.eventId ?? UNKNOWN_LABEL}`,
    `理由: ${record.reason}`,
  ].join(' / ');
}
