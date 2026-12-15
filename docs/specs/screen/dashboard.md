---
sources:
  - web/src/app/page.tsx
  - web/src/app/(protected)/dashboard/page.tsx
  - web/src/lib/dashboard/user-info.ts
  - web/src/components/dashboard/DashboardRoleCards.tsx
  - web/src/components/notify/NotifyButton.tsx
  - web/src/lib/notify/push-error.ts
  - web/src/app/layout.tsx
  - web/src/proxy.ts
sources_hash: a2e995db7908653067abb70f29e0e6fa3bf509081e6d94e0ab8d1e376881685a
---

# ダッシュボード画面

ログインしている利用者の情報を見て、通知の有効化・無効化とエラー履歴への入口を使う、Admin の最初の画面。

## 入口

- パスは `/dashboard`。`/` を開くと、ここへリダイレクトする
- ヘッダーの「Admin」(ホームに戻るリンク) から来る
- 未ログインのときは、プロキシが Auth サービスのサインイン画面 (`/signin`) へリダイレクトし、ログイン後に戻る (nagiyu/nagiyu-nextjs の `docs/auth-middleware.md`)。ログインしていても `users:read` がなければ、[権限なし画面](./forbidden.md) (`/forbidden`) へリダイレクトする。`SKIP_AUTH_CHECK` が `true` のときは、サインイン画面へはリダイレクトせず、`users:read` はテストユーザーのロールで確かめる。ロールが決まらなければ `admin` とする (`getSession()` の既定ロールとそろえる)。プロキシを通ったあとにセッションが取れなかったときも、画面自身が `/signin` へリダイレクトする (戻り先は付かない)。サインイン画面の場所の環境変数 (`NEXT_PUBLIC_AUTH_URL`、`NEXTAUTH_URL`) がどちらもなければ、相対の `/signin` へ移る

## 表示の条件

- `users:read` を持つ利用者 (`admin` と `user-manager`) だけが開ける
- カードは権限で出し分ける。判定は nagiyu/nagiyu-common の `docs/roles-and-permissions.md` に従う ([権限とロール](../term/permission.md))
    - 「通知設定」は `notifications:write` を持つときだけ
    - 「エラー履歴」は `errors:read` を持つときだけ

## 表示するもの

| カード | 内容 | 出る条件 |
|---|---|---|
| ユーザー情報 | 名前 (Auth 側に名前がなく空のときは「未設定」)、メールアドレス、持っているロールの名前の札 (nagiyu/nagiyu-common の `docs/roles-and-permissions.md`)。定義にないロール ID は ID のまま出す | 常に |
| 認証ステータス | 「✓ Auth サービスとの SSO 連携が正常に動作しています」(固定の文言で、実際の状態は確かめていない) と、「JWT の有効期限: YYYY/MM/DD HH:mm」(JST、秒なし)。期限はセッションの有効期限で、Auth.js がセッションを読むたびに再署名する JWT の期限と同じ値 | 常に |
| 通知設定 | このブラウザの通知の状態に応じた文とボタン (下の「状態」)。購読していないあいだは「通知を有効にする」、購読しているあいだは「このブラウザで通知は有効です」の文と「通知を無効にする」 | `notifications:write` |
| エラー履歴 | 説明と、「エラー履歴を表示」のリンク | `errors:read` |

- ヘッダーは「Admin」のタイトル (押すと `/` へ移り、ダッシュボードに戻る) とアカウントメニュー (ログアウト)。作りは nagiyu/nagiyu-ui の `docs/session-header.md` にある。フッターはバージョン (環境変数 `APP_VERSION`、なければ `1.0.0`)、プライバシーポリシー、利用規約 (nagiyu/nagiyu-ui の `docs/footer.md`)

## 状態

- 通知設定カードは、このブラウザに購読があるかで出し分ける。判定はブラウザの Push 購読を読んで行う (nagiyu/nagiyu-react の `docs/push-subscription.md`)

| 状態 | 文 | ボタン |
|---|---|---|
| 判定中 | なし | 「通知を有効にする」(押せない) |
| 購読していない | なし | 「通知を有効にする」 |
| 購読している | 「このブラウザで通知は有効です」 | 「通知を無効にする」 |

- 判定が終わると、ブラウザが Push に対応していなくても「通知を有効にする」は押せる。押すとエラーを出す
- 「通知を有効にする」「通知を無効にする」を押している間は、ボタンに読み込みの表示を出す
- 結果は、ボタンの下に出す
    - 有効化の成功は「通知を有効化しました」(成功の表示)。ボタンは「通知を無効にする」に変わる
    - 無効化の成功は「通知を無効化しました」(成功の表示)。ボタンは「通知を有効にする」に戻る
    - 無効化の失敗は「通知の無効化に失敗しました」(エラーの表示)。原因 (サーバーの削除が失敗した、ネットワークが切れたなど) によらず同じ文言で、ボタンは「通知を無効にする」のまま
    - 失敗は、エラーの表示。文言は、購読の手続きが投げたエラーのメッセージが、手続きの既知のメッセージ (nagiyu/nagiyu-browser の `docs/web-push.md` の失敗したとき) のどれかに一致するときだけ、それを出す。それ以外 (ブラウザが投げた `Registration failed - permission denied` のような英語のメッセージなど) は、画面の既定の文言「通知設定中にエラーが発生しました」を出す。`Error` でない値が投げられても、hook が `Error` に包んで投げ直す (nagiyu/nagiyu-react の `docs/push-subscription.md`)ので、既知のメッセージでなければ既定の文言になる
- 押すたびに、前の結果は消える

## 操作

| 操作 | 結果 |
|---|---|
| 通知を有効にする | ブラウザの許可を求め、Service Worker (`/sw-push.js`) を登録し、公開鍵の取得と購読の登録に [Push 購読 API](../api/notify.md) を使う。流れは[Push 購読の経路](../flow/push-subscription.md) |
| 通知を無効にする | ブラウザの購読があれば、その `endpoint` で [Push 購読 API](../api/notify.md) の購読の削除を先に呼び、成功したらブラウザ側の購読を取り消す。購読がなければ API は呼ばず、ブラウザ側の取り消しだけ行う。流れは[Push 購読の経路](../flow/push-subscription.md) |
| エラー履歴を表示 | [エラー履歴一覧画面](./errors.md) (`/errors`) を開く |

## 画面の見た目

### 通常表示

`admin` ロール。ユーザー情報、認証ステータス、通知設定、エラー履歴の 4 つのカードが出る。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 通常表示 (スマホ)](../../images/screen/dashboard-default-mobile.png) | ![ダッシュボード画面 通常表示 (PC)](../../images/screen/dashboard-default-desktop.png) |

### 通知・履歴の権限がないロール (`user-manager`)

ユーザー情報と認証ステータスだけが出る。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 通知・履歴の権限がないロール (`user-manager`) (スマホ)](../../images/screen/dashboard-no-permission-mobile.png) | ![ダッシュボード画面 通知・履歴の権限がないロール (`user-manager`) (PC)](../../images/screen/dashboard-no-permission-desktop.png) |

### 通知を有効にできたとき

「通知を有効化しました」を緑で出し、「このブラウザで通知は有効です」の文と「通知を無効にする」ボタンに変わる。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 通知を有効にできたとき (スマホ)](../../images/screen/dashboard-notify-enabled-mobile.png) | ![ダッシュボード画面 通知を有効にできたとき (PC)](../../images/screen/dashboard-notify-enabled-desktop.png) |

### ブラウザで通知を拒否したとき

拒否された旨のエラーを出す。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 ブラウザで通知を拒否したとき (スマホ)](../../images/screen/dashboard-notify-denied-mobile.png) | ![ダッシュボード画面 ブラウザで通知を拒否したとき (PC)](../../images/screen/dashboard-notify-denied-desktop.png) |

### ブラウザが Push に対応していないとき

対応していない旨のエラーを出す。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 ブラウザが Push に対応していないとき (スマホ)](../../images/screen/dashboard-notify-unsupported-mobile.png) | ![ダッシュボード画面 ブラウザが Push に対応していないとき (PC)](../../images/screen/dashboard-notify-unsupported-desktop.png) |

### 購読の登録 API が失敗したとき

購読の手続きが投げた、登録の失敗のメッセージ (文言は nagiyu/nagiyu-browser の `docs/web-push.md`) を出す。ブラウザ側の購読は取り消すので、ボタンは「通知を有効にする」のままで、再読み込みしても変わらない ([Push 購読の経路](../flow/push-subscription.md))。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 購読の登録 API が失敗したとき (スマホ)](../../images/screen/dashboard-notify-failed-mobile.png) | ![ダッシュボード画面 購読の登録 API が失敗したとき (PC)](../../images/screen/dashboard-notify-failed-desktop.png) |

### 通知を無効にできたとき

「通知を無効化しました」を緑で出し、ボタンは「通知を有効にする」に戻る。

| スマホ | PC |
|---|---|
| ![ダッシュボード画面 通知を無効にできたとき (スマホ)](../../images/screen/dashboard-notify-disabled-mobile.png) | ![ダッシュボード画面 通知を無効にできたとき (PC)](../../images/screen/dashboard-notify-disabled-desktop.png) |

## つながり

```mermaid
flowchart TD
    R["/ (リダイレクト)"] --> S[ダッシュボード画面]
    H[ヘッダーの Admin] --> S
    S -->|公開鍵・購読の登録・削除| A1[Push 購読 API]
    S -->|エラー履歴を表示| S2[エラー履歴一覧画面]
    S -->|ログイン状態| A2[システム系の API]
```
