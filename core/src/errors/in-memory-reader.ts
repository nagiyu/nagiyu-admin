/**
 * in-memory 実装の ErrorEventReader
 *
 * テスト・ローカル開発用。DynamoDB 版と同じ mapper で Item を読み、発生時刻の降順で返す。
 */

import { toErrorMessage, type ErrorEvent } from '@nagiyu/common';
import {
  ErrorEventMapper,
  InvalidEntityDataError,
  ERROR_EVENT_GSI1_PK,
  InMemoryEntityStore,
  InMemorySingleTableStore,
  buildErrorEventPK,
  type EntityStore,
  type ErrorEventKey,
} from '@nagiyu/aws';
import {
  assertValidRange,
  describeUnreadable,
  logUnreadableErrorEvents,
  normalizeLimit,
  type ErrorEventReader,
  type ListErrorEventsQuery,
  type ListErrorEventsResult,
  type UnreadableErrorEvent,
} from './reader.js';

/**
 * in-memory 実装。
 *
 * 書き込みは持たない。`InMemoryErrorEventWriter` に同じストアを渡して書くと、Item の形
 * (`UpdatedAt` など) が実際の書き込み経路と揃う。
 */
export class InMemoryErrorEventReader implements ErrorEventReader {
  private readonly store: InMemorySingleTableStore;
  private readonly mapper = new ErrorEventMapper();
  private readonly entityStore: EntityStore<ErrorEvent, ErrorEventKey>;

  /**
   * @param store - 共有するストア。`InMemoryErrorEventWriter` と同じストアを渡すと、書いた内容を読める
   */
  constructor(store: InMemorySingleTableStore = new InMemorySingleTableStore()) {
    this.store = store;
    this.entityStore = new InMemoryEntityStore(store, this.mapper);
  }

  /**
   * 共有ストアを空にする。Writer が同じストアに書いた Item も消える。テスト用。
   */
  public reset(): void {
    this.store.clear();
  }

  public async list(query: ListErrorEventsQuery): Promise<ListErrorEventsResult> {
    assertValidRange(query);
    const limit = normalizeLimit(query.limit);
    const fromMillis = query.from ? Date.parse(query.from) : undefined;
    const toMillis = query.to ? Date.parse(query.to) : undefined;

    const items = this.store.queryAllByAttribute({
      attributeName: 'GSI1PK',
      attributeValue: ERROR_EVENT_GSI1_PK,
      gsiSortKeyAttributeName: 'GSI1SK',
    });

    const partitionKey = query.serviceId ? buildErrorEventPK(query.serviceId) : undefined;
    const matched = items
      .filter((item) => partitionKey === undefined || item.PK === partitionKey)
      .map((item) => this.toEntry(item))
      // SK の時刻が読めない記録は、期間指定があれば外す。DynamoDB 版は SK を文字列で範囲比較するため
      // 結果がずれうるが、キー自体が壊れた記録に限られるので近似にとどめる
      .filter(({ time }) =>
        time === undefined
          ? fromMillis === undefined && toMillis === undefined
          : (fromMillis === undefined || time >= fromMillis) &&
            (toMillis === undefined || time <= toMillis)
      )
      // DynamoDB 版は SK の降順で返すため、同時刻の並びも SK に揃える
      .sort((a, b) => (a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0));

    const offset = query.cursor ? Number.parseInt(query.cursor, 10) : 0;
    const start = Number.isFinite(offset) && offset >= 0 ? offset : 0;
    const page = matched.slice(start, start + limit);
    // 実 DynamoDB は Limit 件を評価した時点で LastEvaluatedKey を返すため、ちょうど limit 件で終わるときも cursor が付く
    const nextCursor = page.length === limit ? String(start + page.length) : null;

    const readable: ErrorEvent[] = [];
    const unreadable: UnreadableErrorEvent[] = [];
    for (const entry of page) {
      if (entry.event) {
        readable.push(entry.event);
      } else {
        unreadable.push(entry.unreadable!);
      }
    }
    logUnreadableErrorEvents(unreadable);

    return { items: readable, unreadable, nextCursor };
  }

  /**
   * Item を読んで、絞り込みと並びに使う情報を付ける。
   *
   * 読めない記録は SK の時刻で扱う (DynamoDB 版が SK の範囲で引くのと揃える)。
   * 保存データの不正 (`InvalidEntityDataError`) 以外の例外は投げる。
   */
  private toEntry(item: Record<string, unknown>): {
    sortKey: string;
    time: number | undefined;
    event?: ErrorEvent;
    unreadable?: UnreadableErrorEvent;
  } {
    const sortKey = String(item.SK);
    try {
      const event = this.mapper.toEntity(item);
      return { sortKey, time: event.occurredAt, event };
    } catch (error) {
      if (!(error instanceof InvalidEntityDataError)) {
        throw error;
      }
      const unreadable = describeUnreadable(item, toErrorMessage(error));
      return { sortKey, time: unreadable.occurredAt, unreadable };
    }
  }

  public async findById(
    eventId: string,
    occurredAt: number,
    serviceId: string
  ): Promise<ErrorEvent | null> {
    return this.entityStore.get({ serviceId, occurredAt, eventId });
  }
}
