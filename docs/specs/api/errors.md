---
sources:
  - web/src/app/api/errors/route.ts
  - web/src/app/api/errors/[eventId]/route.ts
  - web/src/lib/errors/occurred-at.ts
  - web/src/lib/api-error-reporting.ts
  - core/src/errors/reader.ts
  - core/src/errors/dynamodb-reader.ts
sources_hash: 076b83f494c54b0af582b71e352eaa7c2d59ba29492cc784e7f7b727450553ec
---

# エラー履歴 API

error-events テーブルに保存された [ErrorEvent](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/term/error-event.md) の一覧と、1 件の取得。読み取り専用で、書き込みと削除はない。

## エンドポイント

| メソッド | パス | 権限 |
|---|---|---|
| GET | `/api/errors` | `errors:read` |
| GET | `/api/errors/{eventId}` | `errors:read` |

## 入力と出力

一覧 (`GET /api/errors`) の問い合わせ。

| 項目 | 条件 |
|---|---|
| `serviceId` | 任意。指定すると、そのサービスの履歴だけを返す。前後の空白は除いて読み、空 (空白だけを含む) なら指定なし |
| `from`、`to` | 任意。`Date.parse` で読める日時 (ISO 8601 を想定)。その時刻を含む範囲に絞る。`from` が `to` より後ならエラー |
| `limit` | 任意。1〜100、省略するか空 (`limit=`) なら 50 |
| `lastKey` | 任意。前のページの応答でもらった `pagination.lastKey` をそのまま渡す。空なら指定なし。同じ `serviceId`、`from`、`to` の問い合わせにだけ使える |

- `limit` と `lastKey` の読み方と応答の形は nagiyu/nagiyu-nextjs の `docs/pagination.md` に従う

- 発生時刻の新しい順に返す。同じ時刻のものは並びキー (`OCCURRED#{ISO 8601}#{eventId}`) の降順。`serviceId` を指定すると、そのサービスのパーティションを、指定しなければ全サービスを横断する索引を引く ([エラーイベントのテーブル](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/data/error-events.md))
- 出力は `{ items, pagination: { count, lastKey? }, unreadable }`。`items` は ErrorEvent (`eventId`、`serviceId`、`source`、`severity`、`title`、`message`、`context`、`occurredAt`)。`context` は JSON の文字列で、`occurredAt` は epoch ミリ秒 ([ErrorEvent](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/term/error-event.md))
- `lastKey` は、`limit` 件に達したときに付く。ちょうど `limit` 件で終わるときも付くことがあり、その次のページは空になる
- 保存されている項目が読めない (必須の項目がない、型が違う、`source` や `severity` が許可外) ときは、その項目を `items` から外し、`unreadable` に入れて 200 で返す ([エラーイベントのテーブル](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/data/error-events.md))
    - `unreadable` は常に配列。1 件は `{ serviceId?, occurredAt?, eventId?, reason }` で、`serviceId`・`occurredAt` (epoch ミリ秒)・`eventId` は保存のキーから取り、取れないものは省く。`reason` は読めなかった原因の文
    - 読めない項目も `limit` 件のうちに数える。`pagination.count` は `items` の件数で、読めない項目を含まない
    - 読めない項目があったことは、件数と先頭 10 件の内訳をサーバーのログにも出す
    - 保存データの不正以外の例外は、今までどおり 500 になる

詳細 (`GET /api/errors/{eventId}`) の問い合わせ。

| 項目 | 条件 |
|---|---|
| `at` | 必須。発生時刻。数字だけなら epoch ミリ秒、そうでなければ日時の文字列 (ISO 8601 を想定) として読む ([エラー詳細のキー](../term/error-event-key.md)) |
| `serviceId` | 必須 |

- 3 つ組で 1 件を引き、ErrorEvent をそのまま返す

## エラー

| 条件 | 状態 | `error` |
|---|---|---|
| 未ログイン | 401 | `UNAUTHORIZED` |
| 権限がない | 403 | `FORBIDDEN` |
| `from` か `to` が日時として読めない (空文字を含む) | 400 | `INVALID_REQUEST` |
| `from` が `to` より後 | 400 | `INVALID_REQUEST` |
| `limit` が数字として読めない、または 1〜100 の範囲外 | 400 | `INVALID_REQUEST` (本文は「limit は 1 から 100 の間で指定してください」) |
| `lastKey` が読めない (デコードできない)、または今の問い合わせのキーと合わない | 400 | `INVALID_REQUEST` |
| 詳細で `at` が読めない (数字だけで日時の範囲を超える値、20 桁など、を含む)、`serviceId` がない | 400 | `INVALID_REQUEST` |
| 詳細で該当の履歴がない (期限切れで消えたものを含む) | 404 | `NOT_FOUND` |
| 取得の失敗 (テーブル名の環境変数がない、詳細で保存データが読めないなど) | 500 | `INTERNAL_ERROR` |

- 500 の本文は、一覧が「エラー履歴の取得に失敗しました」、詳細が「エラー詳細の取得に失敗しました」。形は[API のエラー応答](../term/api-error.md)
- `lastKey` は、base64url の JSON としてデコードできるかに加えて、中身が今の問い合わせの続きを指すかを確かめる。キーの項目が過不足なく文字列で並び (`serviceId` を指定したときは `PK` と `SK`、しないときは `PK`、`SK`、`GSI1PK`、`GSI1SK`)、パーティションのキーが問い合わせと同じで、並びキーが `OCCURRED#` で始まり、`from` と `to` の範囲に入っていなければ 400 にする。保存先がこれらを受け付けず 500 になるのを避けるため

## つながり

```mermaid
flowchart TD
    C[外部の呼び出し元] -->|一覧・詳細| A[エラー履歴 API]
    A --> D[(error-events テーブル)]
    S1[エラー履歴一覧画面] -.->|同じ読み取りの部品を直接使う| D
    S2[エラー詳細画面] -.->|同じ読み取りの部品を直接使う| D
```
