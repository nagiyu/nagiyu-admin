---
sources:
  - web/src/app/(protected)/errors/[eventId]/page.tsx
  - web/src/lib/errors/occurred-at.ts
  - web/src/app/error.tsx
  - web/src/app/not-found.tsx
  - core/src/errors/dynamodb-reader.ts
  - web/src/lib/errors/back-href.ts
  - web/src/components/errors/SeverityChip.tsx
sources_hash: 3c27a493fa7be728997206cd7d83f06960e9435d47e42bb26d4faf0537d68f85
---

# エラー詳細画面

[エラーイベント](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/term/error-event.md) 1 件の、メタ情報・本文・コンテキストを見る。

## 入口

- パスは `/errors/{eventId}`。問い合わせに `at` (発生時刻) と `serviceId` が要る ([エラー詳細のキー](../term/error-event-key.md))
- 一覧の「詳細」と、エラーの Web Push 通知のタップから来る ([stream-handler](../batch/stream-handler.md))
- 未ログインのとき (セッションが取れないとき) は、画面自身が Auth サービスのサインイン画面 (`/signin`) へリダイレクトする。戻り先は付かない。サインイン画面の場所は環境変数 `NEXT_PUBLIC_AUTH_URL`、なければ `NEXTAUTH_URL` で、どちらもなければ相対の `/signin` へ移る

## 表示の条件

- `errors:read` を持つ利用者だけ。権限がなければ「アクセス権限がありません」を出し、履歴は読まない ([権限とロール](../term/permission.md)、nagiyu/nagiyu-ui の `docs/feedback-views.md`)。その下に「← ダッシュボードへ戻る」のボタンが付く
- `at` が読めない (数字だけの文字列でなく、日時としても解釈できない。数字だけでも日時の範囲を超える値を含む)、または `serviceId` がないときは、履歴を読まずに「ページが見つかりません」を出す。「トップページへ戻る」のボタンが付く

## 表示するもの

| 部分 | 内容 |
|---|---|
| 見出し | 重大度のバッジと、タイトル |
| メタ情報 | `eventId`、`serviceId`、`source` (`application` など)、発生時刻 (JST。秒まで)、発生時刻 (UTC。ISO 8601) |
| 本文 | メッセージ。改行はそのまま出し、長い文は折り返す |
| コンテキスト | JSON として読めれば、2 スペースで整形して出す。読めなければ、文字列のまま出す |

- 重大度の見た目は一覧と同じ (`info` は青の塗り、`warning` は橙の塗り、`error` は赤の枠線、`critical` は赤の塗り)
- 上に「← エラー履歴に戻る」がある。行き先は、問い合わせの `back` が `/errors` ちょうど、または `/errors?` で始まるときはそれ、それ以外 (未指定、他のパス、`//` で始まる値など) は `/errors`。外部へ飛ばさないため。通知から来たときは `back` がないので `/errors` になる

## 状態

- 該当の履歴がないとき (期限の 180 日を過ぎて消えたものを含む) は、「ページが見つかりません」を出す
- 履歴の読み込みが失敗したとき (保存された項目が読めない、テーブル名の環境変数がないなど) は、共通のエラー画面「エラーが発生しました」を出す (nagiyu/nagiyu-ui の `docs/feedback-views.md`)

## 操作

| 操作 | 結果 |
|---|---|
| エラー履歴に戻る | [エラー履歴一覧画面](./errors.md)を開く。一覧から来たときは `back` の URL なので、絞り込みとページの位置を引き継ぐ。通知などで `back` がないときは、絞り込みのない `/errors` になる |

- 画面は [エラー履歴 API](../api/errors.md) を呼ばず、API と同じ読み取りの部品をサーバーで直接使う

## 画面の見た目

### 通常表示

CloudWatch Alarm 由来の例。コンテキストは JSON を整形して出す。

| スマホ | PC |
|---|---|
| ![エラー詳細画面 通常表示 (スマホ)](../../images/screen/error-detail-default-mobile.png) | ![エラー詳細画面 通常表示 (PC)](../../images/screen/error-detail-default-desktop.png) |

### 指定した履歴がないとき

「ページが見つかりません」を出す。リンクの `at` や `serviceId` が足りないときも同じ。

| スマホ | PC |
|---|---|
| ![エラー詳細画面 指定した履歴がないとき (スマホ)](../../images/screen/error-detail-not-found-mobile.png) | ![エラー詳細画面 指定した履歴がないとき (PC)](../../images/screen/error-detail-not-found-desktop.png) |

### 権限がないとき (`user-manager`)

「アクセス権限がありません」を出し、履歴は読まない。

| スマホ | PC |
|---|---|
| ![エラー詳細画面 権限がないとき (`user-manager`) (スマホ)](../../images/screen/error-detail-access-denied-mobile.png) | ![エラー詳細画面 権限がないとき (`user-manager`) (PC)](../../images/screen/error-detail-access-denied-desktop.png) |

## つながり

```mermaid
flowchart TD
    L[エラー履歴一覧画面] -->|詳細| S[エラー詳細画面]
    P[Web Push 通知のタップ] --> S
    S -->|同じ読み取りの部品| T[(error-events テーブル)]
    A[エラー履歴 API] --> T
    S -->|戻る| L
```
