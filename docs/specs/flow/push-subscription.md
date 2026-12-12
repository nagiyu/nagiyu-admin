---
sources:
  - web/src/components/notify/NotifyButton.tsx
  - web/src/components/dashboard/DashboardRoleCards.tsx
  - web/public/sw-push.js
  - web/src/app/api/notify/subscribe/route.ts
  - web/src/app/api/notify/vapid-key/route.ts
  - core/src/notify/subscription-repository.ts
  - core/src/notify/web-push-sender.ts
sources_hash: 0da11d1f76e53372d133da628d462588c18d28ecf6425a874593fb146380a23b
---

# Push 購読の経路

管理者のブラウザが [Web Push の購読](../term/push-subscription.md)を作って Admin に登録し、通知を受け取れるようになるまでの流れと、ダッシュボードから購読を取り消す流れ。通知を出す側は[エラー通知の経路](./error-notification.md)にある。

## 起点

- 管理者が、ダッシュボードの「通知設定」カードの「通知を有効にする」を押す。カードは `notifications:write` を持つ利用者にだけ出る ([権限とロール](../term/permission.md))
- 通知を止めるときは、同じカードの「通知を無効にする」を押す。このボタンは、このブラウザに購読があるときだけ出る
- Admin は、Service Worker の登録と購読の送り直しを layout では行わない。購読は、このボタンを押したときだけ作る

## 経路

購読の手続き (対応判定、許可、Service Worker の登録、購読の作成) はブラウザ側の共通部品が行う。手続きの詳細と失敗時のメッセージは nagiyu/nagiyu-browser の `docs/web-push.md`、状態を持つ hook は nagiyu/nagiyu-react の `docs/push-subscription.md`、全体の流れは nagiyu/nagiyu-common の `docs/web-push.md` にある。

```mermaid
flowchart TD
    A[① 通知を有効にする] --> B{② 対応と許可}
    B -->|満たさない| X([エラーを表示])
    B -->|満たす| C[③ 既存の Service Worker の登録を使う<br/>なければ /sw-push.js を登録]
    C --> D{④ 既存の購読がある}
    D -->|いいえ| E[⑤ 公開鍵を取得して購読を作る]
    D -->|はい| F[⑥ 購読を Admin に登録]
    E --> F
    F --> G([⑦ 保存して成功を表示])
```

Admin が共通部品に渡す設定は次のとおり。

| 項目 | 値 |
|---|---|
| 公開鍵を返す API | `/api/notify/vapid-key` |
| 購読を送る API | `/api/notify/subscribe` |
| 送る本文の形 | 購読の JSON をそのまま (`raw`) |
| Service Worker | `/sw-push.js` |

| 段 | 内容 |
|---|---|
| ⑤ | 公開鍵は環境変数 `VAPID_PUBLIC_KEY` から返す ([シークレット](../resource/secrets.md)) |
| ⑥ | 既存の購読があっても、押すたびにサーバーへ登録し直す。Admin は `notifications:write` を確かめて、購読を保存する。保存は、同じ `endpoint` なら上書き |
| ⑦ | 「通知を有効化しました」を出す |

## 無効にする経路

```mermaid
flowchart TD
    A[① 通知を無効にする] --> B{② ブラウザに購読がある}
    B -->|ない| E
    B -->|ある| C[③ endpoint で購読の削除 API を呼ぶ]
    C -->|失敗| X([エラーを表示<br/>ブラウザ側の購読は残る])
    C -->|成功| E[④ ブラウザ側の購読を取り消す]
    E --> G([⑤ 無効化の成功を表示])
```

| 段 | 内容 |
|---|---|
| ② | ブラウザの Service Worker の登録から、いまの購読を読む |
| ③ | `DELETE /api/notify/subscribe` に `{ endpoint }` を送る ([Push 購読 API](../api/notify.md))。応答が成功でなければ失敗として扱い、ブラウザ側は取り消さない |
| ④ | 購読の `unsubscribe` を呼ぶ。サーバーには何も送らない |
| ⑤ | 「通知を無効化しました」を出し、ボタンは「通知を有効にする」に戻る |

- サーバーの削除を先に行うのは、サーバーが失敗したときにブラウザの購読を残し、画面からもう一度消し直せるようにするため。ブラウザの購読を先に消すと、サーバーに購読だけが残り、画面からは消せなくなる
- ブラウザに購読がなければ (ほかの手段で取り消されたあとなど)、API は呼ばずにブラウザ側の取り消しだけ行う

## 届く先

- 購読は Admin 自身のテーブルに保存され ([Admin のテーブル](../data/main-table.md))、通知を出すときに全件が読まれる
    - 本流のエラー通知は [stream-handler](../batch/stream-handler.md)
    - 自己監視の通知は [SNS 受信 API](../api/notify-sns.md)
- 通知が届いたときは、Service Worker (`/sw-push.js`) が出す
    - 通知の本文は JSON で、題名・本文・アイコン・`data` を持つ。題名と本文を受け取った内容で出し、足りない項目は既定 (題名「Admin 通知」、本文「エラー通知を受信しました」) で補う
    - 中身が JSON として読めなければ、題名は「Admin 通知」のまま、本文に受け取った文字列を出す
    - タップすると、通知の `data.url` を開く。`data.url` がなければ `/dashboard`
    - URL が相対のパス (SNS 受信 API の通知の `/dashboard`) で、同じパスのタブがあれば、そのタブを前面に出す
    - エラー通知の URL は絶対 URL で、この照合に一致しない ([エラー詳細のキー](../term/error-event-key.md))

## 失敗・取りこぼしのとき

- ブラウザが対応していない、許可されない、または登録 API が失敗したときは、画面にエラー (ボタンの下) を出す
- 登録 API は、権限がなくて 403 のときも、500 のときも、画面には共通部品の登録失敗のメッセージを出す (nagiyu/nagiyu-browser の `docs/web-push.md`)
- 有効にする経路が失敗したら、Admin はブラウザ側の購読を取り消す。共通部品は登録 API が失敗してもブラウザ側の購読を残し、画面はブラウザに購読があれば「有効」と出すので、残すと、サーバーに購読が無いまま、再読み込みのあとに「通知を無効にする」だけが出る。取り消しが失敗しても、画面には元の失敗のメッセージを出す
- 無効化は、削除 API が失敗しても、ネットワークが切れても、ブラウザ側の購読を取り消す手続きが失敗しても、画面には「通知の無効化に失敗しました」を出す。削除 API が失敗したときは、ブラウザ側の購読が残るので、もう一度押すと消し直せる。削除 API が成功したあとでブラウザ側の取り消しが失敗したときは、サーバーの購読だけがない状態になる。もう一度押すと、削除 API は該当なし (`deletedCount` 0) で成功し、ブラウザ側を取り消す
- 送信のときに無効と分かった購読は、その場で削除される ([Web Push の購読](../term/push-subscription.md))。ダッシュボード以外 (ブラウザの設定など) で購読を取り消した場合は、サーバーには次の送信まで残る
- 購読が 1 件もなければ、通知は送られない

## つながり

```mermaid
flowchart TD
    D[ダッシュボード画面] -->|公開鍵・購読の登録・削除| API[Push 購読 API]
    API --> T[(購読<br/>Admin のテーブル)]
    T --> SH[stream-handler]
    T --> SNS[SNS 受信 API]
    SH --> P[管理者のブラウザ<br/>Service Worker]
    SNS --> P
```
