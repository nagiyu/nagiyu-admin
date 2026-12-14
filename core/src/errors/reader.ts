/**
 * ErrorEventReader インタフェース定義
 *
 * Admin Web で永続化済みエラーイベントを参照するための読み取り専用 API。
 */

import { InvalidInputError, logger, toErrorMessage, type ErrorEvent } from '@nagiyu/common';
import {
  ERROR_EVENT_GSI1_PK,
  ERROR_EVENT_PK_PREFIX,
  ERROR_EVENT_SK_PREFIX,
  InvalidEntityDataError,
  buildErrorEventPK,
  type ErrorEventMapper,
} from '@nagiyu/aws';

/**
 * 一覧取得時のクエリパラメータ
 */
export type ListErrorEventsQuery = {
  /** サービス ID で絞り込み（未指定なら全サービス） */
  serviceId?: string;
  /** 開始時刻（ISO-8601、含む）。SK の範囲比較に使うため ISO 文字列で受ける */
  from?: string;
  /** 終了時刻（ISO-8601、含む）。SK の範囲比較に使うため ISO 文字列で受ける */
  to?: string;
  /** 1 ページの最大件数（既定 50、最大 100） */
  limit?: number;
  /** ページング cursor（前回の応答で受け取った nextCursor） */
  cursor?: string;
};

/**
 * 読めなかった記録の情報。
 *
 * キーから取れる項目だけを持つ。キーが読めなければその項目は無い。
 */
export type UnreadableErrorEvent = {
  serviceId?: string;
  /** 発生時刻 (epoch ミリ秒)。SK に埋め込まれた ISO 文字列から取る */
  occurredAt?: number;
  eventId?: string;
  /** 読めなかった理由 */
  reason: string;
};

/**
 * 一覧取得の結果
 */
export type ListErrorEventsResult = {
  items: ErrorEvent[];
  /** 保存データが不正で読めなかった記録。ページの 1 件として数える */
  unreadable: UnreadableErrorEvent[];
  /** 次ページがある場合の cursor、なければ null */
  nextCursor: string | null;
};

/**
 * エラーイベント参照 API
 */
export interface ErrorEventReader {
  /**
   * 条件に合致するエラーイベントを時系列降順で取得する。
   */
  list(query: ListErrorEventsQuery): Promise<ListErrorEventsResult>;

  /**
   * eventId と occurredAt (epoch ミリ秒) を指定して 1 件取得する。
   * 該当が無い、もしくは TTL で削除済みの場合は null を返す。
   *
   * @throws InvalidEntityDataError 保存データが読めないとき
   */
  findById(eventId: string, occurredAt: number, serviceId: string): Promise<ErrorEvent | null>;
}

/**
 * 既定の最大取得件数
 */
export const DEFAULT_LIST_LIMIT = 50;

/**
 * 上限となる最大取得件数
 */
export const MAX_LIST_LIMIT = 100;

const ERROR_MESSAGES = {
  UNREADABLE_ERROR_EVENTS: '読めないエラー履歴を除外して一覧を返します',
  INVALID_CURSOR: 'cursor が不正な形式です',
  INVALID_RANGE: 'from は to よりも前の時刻である必要があります',
} as const;

/**
 * from が to より後の範囲指定を拒否する。
 *
 * 実装ごとに判定がずれないよう、DynamoDB 版と in-memory 版で共有する。
 *
 * @throws InvalidInputError from が to より後のとき
 */
export function assertValidRange(query: Pick<ListErrorEventsQuery, 'from' | 'to'>): void {
  if (query.from && query.to && Date.parse(query.from) > Date.parse(query.to)) {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_RANGE);
  }
}

/**
 * 不透明な cursor 文字列に DynamoDB の LastEvaluatedKey をエンコードする。
 */
export function encodeCursor(lastEvaluatedKey: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(lastEvaluatedKey), 'utf-8').toString('base64url');
}

/**
 * cursor 文字列から DynamoDB の LastEvaluatedKey をデコードする。
 *
 * @throws InvalidInputError cursor が不正な場合
 */
export function decodeCursor(cursor: string): Record<string, unknown> {
  try {
    const json = Buffer.from(cursor, 'base64url').toString('utf-8');
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('parsed result is not an object');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_CURSOR);
  }
}

/**
 * デコードした cursor が、問い合わせに対する正しい開始キーかを検査する。
 *
 * DynamoDB は問い合わせと合わない ExclusiveStartKey を ValidationException で拒否し、
 * 呼び出し側では 500 になる。外から渡される cursor はここで 400 にそろえる。
 *
 * @param cursor - デコード済みの cursor
 * @param condition.serviceId - 指定時はベーステーブル、未指定なら GSI の問い合わせとして検査する
 * @param condition.fromKey - 並びキーの下限 (含む)
 * @param condition.toKey - 並びキーの上限 (含む)
 * @throws InvalidInputError 問い合わせと合わないとき
 */
export function assertCursorMatchesQuery(
  cursor: Record<string, unknown>,
  condition: { serviceId?: string; fromKey?: string; toKey?: string }
): void {
  const useGsi = !condition.serviceId;
  const expectedKeys = useGsi ? ['GSI1PK', 'GSI1SK', 'PK', 'SK'] : ['PK', 'SK'];
  const actualKeys = Object.keys(cursor).sort();
  const sameKeys =
    actualKeys.length === expectedKeys.length &&
    actualKeys.every((key, index) => key === expectedKeys[index]);
  if (!sameKeys) {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_CURSOR);
  }

  const { PK, SK, GSI1PK, GSI1SK } = cursor;
  if (
    typeof PK !== 'string' ||
    typeof SK !== 'string' ||
    (useGsi && (typeof GSI1PK !== 'string' || typeof GSI1SK !== 'string'))
  ) {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_CURSOR);
  }

  const partitionKeyMatches = useGsi
    ? GSI1PK === ERROR_EVENT_GSI1_PK && PK.startsWith(ERROR_EVENT_PK_PREFIX)
    : PK === buildErrorEventPK(condition.serviceId!);
  // mapper は GSI1SK に SK をそのまま入れるため、食い違う開始キーは実在しない
  const sortKeyMatches = SK.startsWith(ERROR_EVENT_SK_PREFIX) && (!useGsi || GSI1SK === SK);
  const inRange =
    (condition.fromKey === undefined || SK >= condition.fromKey) &&
    (condition.toKey === undefined || SK <= condition.toKey);
  if (!partitionKeyMatches || !sortKeyMatches || !inRange) {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_CURSOR);
  }
}

/**
 * in-memory 実装の cursor (読み飛ばす件数) を読む。
 *
 * @throws InvalidInputError 非負整数の文字列でないとき
 */
export function parseOffsetCursor(cursor: string): number {
  if (!/^\d+$/.test(cursor)) {
    throw new InvalidInputError(ERROR_MESSAGES.INVALID_CURSOR);
  }
  return Number(cursor);
}

/**
 * limit を既定値・上限に丸める。
 */
export function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined) {
    return DEFAULT_LIST_LIMIT;
  }
  if (limit < 1) {
    return 1;
  }
  if (limit > MAX_LIST_LIMIT) {
    return MAX_LIST_LIMIT;
  }
  return Math.floor(limit);
}

/** ログに出す読めなかった記録の最大件数。多数壊れていてもログを肥大させない */
const MAX_LOGGED_UNREADABLE = 10;

/**
 * Item のキーから、読めなかった記録の情報を取り出す。
 *
 * SK は `OCCURRED#{ISO}#{eventId}`。ISO は `#` を含まないため、最初の `#` までを時刻とする。
 */
export function describeUnreadable(
  item: Record<string, unknown>,
  reason: string
): UnreadableErrorEvent {
  const result: UnreadableErrorEvent = { reason };

  if (typeof item.PK === 'string' && item.PK.startsWith(ERROR_EVENT_PK_PREFIX)) {
    result.serviceId = item.PK.slice(ERROR_EVENT_PK_PREFIX.length);
  }

  if (typeof item.SK === 'string' && item.SK.startsWith(ERROR_EVENT_SK_PREFIX)) {
    const rest = item.SK.slice(ERROR_EVENT_SK_PREFIX.length);
    const separator = rest.indexOf('#');
    if (separator >= 0) {
      const occurredAt = Date.parse(rest.slice(0, separator));
      if (!Number.isNaN(occurredAt)) {
        result.occurredAt = occurredAt;
      }
      result.eventId = rest.slice(separator + 1);
    }
  }

  return result;
}

/**
 * Item の一覧を、読めた記録と読めなかった記録に分ける。
 *
 * 1 件の不正な記録で一覧全体を失敗させないための分割。
 * 保存データの不正 (`InvalidEntityDataError`) 以外の例外は握りつぶさず投げる。
 */
export function splitReadableErrorEvents(
  mapper: ErrorEventMapper,
  items: Record<string, unknown>[]
): { items: ErrorEvent[]; unreadable: UnreadableErrorEvent[] } {
  const readable: ErrorEvent[] = [];
  const unreadable: UnreadableErrorEvent[] = [];
  for (const item of items) {
    try {
      readable.push(mapper.toEntity(item));
    } catch (error) {
      if (!(error instanceof InvalidEntityDataError)) {
        throw error;
      }
      unreadable.push(describeUnreadable(item, toErrorMessage(error)));
    }
  }
  return { items: readable, unreadable };
}

/**
 * 読めなかった記録を握りつぶさずに記録する。件数は全件、内訳は先頭の一部だけを出す。
 */
export function logUnreadableErrorEvents(unreadable: UnreadableErrorEvent[]): void {
  if (unreadable.length === 0) {
    return;
  }
  logger.error(ERROR_MESSAGES.UNREADABLE_ERROR_EVENTS, {
    unreadableCount: unreadable.length,
    unreadable: unreadable.slice(0, MAX_LOGGED_UNREADABLE),
  });
}
