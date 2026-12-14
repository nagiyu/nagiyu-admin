/**
 * エラー履歴の一覧と詳細の間で、絞り込みを引き継ぐためのリンクの組み立てと検証
 */

const LIST_PATH = '/errors';

/**
 * 一覧の URL (パスと問い合わせ) を組み立てる。
 *
 * @param params.serviceId - 指定時のみ付ける
 * @param params.period - 解決後の期間の値
 * @param params.cursor - 指定時のみ付ける
 */
export function buildErrorsListHref(params: {
  serviceId?: string;
  period: string;
  cursor?: string | null;
}): string {
  const search = new URLSearchParams();
  if (params.serviceId) {
    search.set('serviceId', params.serviceId);
  }
  search.set('period', params.period);
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  return `${LIST_PATH}?${search.toString()}`;
}

/**
 * 詳細画面の「戻る」の行き先を決める。
 *
 * `back` は利用者が書き換えられる値なので、一覧の URL と分かるものだけを使い、
 * 外部サイトへのリダイレクトにならないよう、それ以外は一覧の既定の URL にする。
 */
export function resolveBackHref(back: string | string[] | null | undefined): string {
  // 同じ名前の問い合わせが重なると配列で届く
  if (typeof back === 'string' && (back === LIST_PATH || back.startsWith(`${LIST_PATH}?`))) {
    return back;
  }
  return LIST_PATH;
}
