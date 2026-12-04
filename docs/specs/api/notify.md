---
sources:
  - web/src/app/api/notify/subscribe/route.ts
  - web/src/app/api/notify/vapid-key/route.ts
  - web/src/lib/api-error-reporting.ts
  - core/src/notify/subscription-repository.ts
sources_hash: 6f021e64746fa578d8bdf0be08f00fe01a043dfcf7c3f5e0b3bf39474c76b4a3
---

# Push 購読 API

管理者のブラウザが Web Push を受け取るための、[購読](../term/push-subscription.md)の登録と解除、VAPID 公開鍵の取得。

## エンドポイント

| メソッド | パス | 権限 |
|---|---|---|
| GET | `/api/notify/vapid-key` | なし (ログイン不要) |
| POST | `/api/notify/subscribe` | `notifications:write` |
| DELETE | `/api/notify/subscribe` | `notifications:write` |

## 入力と出力

- 公開鍵の取得は `{ publicKey }` を返す。値は環境変数 `VAPID_PUBLIC_KEY`。ブラウザが購読を作るときに使う。作りは nagiyu/nagiyu-nextjs の `docs/push-routes.md` の VAPID 公開鍵と同じ
- 登録 (POST) の入力は購読そのもの。`{ subscription: ... }` で包まず、`endpoint` と `keys` をそのまま本文に置く
    - 検証は nagiyu/nagiyu-nextjs の `docs/push-routes.md` に従う (`endpoint` の条件は nagiyu/nagiyu-common の `docs/web-push.md`)
    - 通ると、セッションの利用者 ID を付けて保存し、200 で `{ success: true, subscriptionId }` を返す。同じ `endpoint` はすでにあれば上書きで、件数は増えない
- 解除 (DELETE) の入力は `{ endpoint }` (空でない文字列)。その `endpoint` の購読をすべて消し、200 で `{ success: true, deletedCount }` を返す。該当がなければ `deletedCount` は 0 で、エラーにはならない
- 登録も解除も、購読は利用者に関係なく全体で 1 つの集まりとして扱う。解除は、登録した利用者かどうかを確かめない
- 解除は、ダッシュボード画面の「通知を無効にする」から呼ぶ。ブラウザの購読の `endpoint` を送り、成功してからブラウザ側の購読を取り消す ([Push 購読の経路](../flow/push-subscription.md))

## エラー

| 条件 | 状態 | `error` |
|---|---|---|
| 未ログイン | 401 | `UNAUTHORIZED` |
| `notifications:write` がない | 403 | `FORBIDDEN` |
| 本文が JSON のオブジェクトでない (nagiyu/nagiyu-nextjs の `docs/request-body.md`) | 400 | `INVALID_REQUEST` (「リクエストボディが不正です」) |
| 登録で購読の形が不正 | 400 | `INVALID_REQUEST` (「サブスクリプション情報が不正です」) |
| 解除で `endpoint` がない、空 | 400 | `INVALID_REQUEST` (「リクエストボディが不正です」) |
| 保存・削除の失敗 (テーブル名の環境変数がないなど) | 500 | `INTERNAL_ERROR` (「サブスクリプション処理に失敗しました」) |
| 公開鍵が未設定 (公開鍵の取得) | 500 | `INTERNAL_ERROR` (「VAPID公開鍵が設定されていません」) |

- 権限の判定は、登録と解除で同じ。形は[API のエラー応答](../term/api-error.md)
- 500 は、Admin 自身の履歴へ報告する。題名は、登録が「Web API: プッシュサブスクリプション登録エラー」、解除が「Web API: プッシュサブスクリプション削除エラー」、公開鍵の取得が「Web API: VAPID 公開鍵取得エラー」

## つながり

```mermaid
flowchart TD
    S[ダッシュボード画面<br/>通知を有効にする・無効にする] -->|公開鍵| A[Push 購読 API]
    S -->|購読の登録・削除| A
    A --> D[(購読<br/>Admin のテーブル)]
    D --> H[stream-handler]
    D --> N[SNS 受信 API]
```
