import { InvalidInputError } from '@nagiyu/common';
import type {
  ErrorEventReader,
  ListErrorEventsQuery,
  ListErrorEventsResult,
} from '@nagiyu/admin-core';

export const INVALID_CURSOR_WARNING = 'ページの位置が読めないため、最初のページを表示しています';

/**
 * 一覧を読む。cursor が読めないときは、cursor を外して 1 ページ目を読み直す。
 *
 * ブックマークや手で書き換えた URL の cursor が壊れていても、一覧を開けるようにするため。
 * cursor を付けていない問い合わせの `InvalidInputError` と、それ以外の例外は投げ直す。
 *
 * @returns 一覧の結果と、cursor を外して読み直したか
 */
export async function listWithCursorFallback(
  reader: Pick<ErrorEventReader, 'list'>,
  query: ListErrorEventsQuery
): Promise<{ result: ListErrorEventsResult; cursorIgnored: boolean }> {
  try {
    return { result: await reader.list(query), cursorIgnored: false };
  } catch (error) {
    if (!(error instanceof InvalidInputError) || !query.cursor) {
      throw error;
    }
    const withoutCursor: ListErrorEventsQuery = { ...query };
    delete withoutCursor.cursor;
    return { result: await reader.list(withoutCursor), cursorIgnored: true };
  }
}
