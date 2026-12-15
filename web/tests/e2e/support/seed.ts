/**
 * E2E が使うエラー履歴の seed。
 *
 * 履歴はサーバー側が DynamoDB から読むため、ブラウザ側のモックでは入れられない。
 * 偽の DynamoDB に globalSetup が 1 回だけ入れ、テストは読むだけにする
 * (並列のテストが件数を変えると、ページ送りの確かめが揺れるため)。
 */

/** 履歴の件数。一覧の 1 ページの件数 (50) を超え、3 ページに分かれる */
export const SEED_COUNT = 120;
/** 一覧の 1 ページの件数 */
export const PAGE_SIZE = 50;

export const SEED_SERVICE_IDS = ['e2e-alpha', 'e2e-beta', 'e2e-gamma'] as const;
const SEVERITIES = ['info', 'warning', 'error', 'critical'] as const;

/** 最新の履歴の時刻。実行日に左右されないよう固定し、そこから 10 分ずつさかのぼる */
const LATEST_OCCURRED_AT = Date.parse('2026-02-28T01:00:00Z');
const STEP_MS = 10 * 60 * 1000;

export interface SeedEvent {
  eventId: string;
  serviceId: string;
  severity: (typeof SEVERITIES)[number];
  title: string;
  message: string;
  context: string;
  occurredAt: number;
}

export const eventTitle = (index: number): string => `E2E エラー ${String(index).padStart(3, '0')}`;

/** index 0 が最新。一覧は新しい順に並ぶ */
export const SEED_EVENTS: SeedEvent[] = Array.from({ length: SEED_COUNT }, (_, i) => ({
  eventId: `e2e-event-${String(i).padStart(3, '0')}`,
  serviceId: SEED_SERVICE_IDS[i % SEED_SERVICE_IDS.length],
  severity: SEVERITIES[i % SEVERITIES.length],
  title: eventTitle(i),
  message: `E2E メッセージ ${i}\n2 行目 ${i}`,
  context: JSON.stringify({ index: i, nested: { values: [1, 2, 3] } }),
  occurredAt: LATEST_OCCURRED_AT - i * STEP_MS,
}));

const s = (value: string) => ({ S: value });
const n = (value: number) => ({ N: String(value) });

/** error-events テーブルの 1 件分の項目 (AttributeValue 形式)。キーの作りは ErrorEventMapper と同じ */
function toItem(event: SeedEvent): Record<string, unknown> {
  const sortKey = `OCCURRED#${new Date(event.occurredAt).toISOString()}#${event.eventId}`;
  return {
    PK: s(`ERROR_EVENT#${event.serviceId}`),
    SK: s(sortKey),
    Type: s('ErrorEvent'),
    GSI1PK: s('ERROR_EVENT_ALL'),
    GSI1SK: s(sortKey),
    EventID: s(event.eventId),
    ServiceID: s(event.serviceId),
    Source: s('application'),
    Severity: s(event.severity),
    Title: s(event.title),
    Message: s(event.message),
    Context: s(event.context),
    OccurredAt: n(event.occurredAt),
    CreatedAt: n(event.occurredAt),
    UpdatedAt: n(event.occurredAt),
  };
}

/** 偽の DynamoDB を空にして、履歴を入れ直す */
export async function seedErrorEvents(endpoint: string, table: string): Promise<void> {
  const reset = await fetch(`${endpoint}/__reset`, { method: 'POST' });
  if (!reset.ok) {
    throw new Error(`偽の DynamoDB の初期化に失敗しました: ${reset.status}`);
  }
  const seed = await fetch(`${endpoint}/__seed`, {
    method: 'POST',
    body: JSON.stringify({ table, items: SEED_EVENTS.map(toItem) }),
  });
  if (!seed.ok) {
    throw new Error(`エラー履歴の投入に失敗しました: ${seed.status}`);
  }
}
