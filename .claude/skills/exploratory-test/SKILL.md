---
name: exploratory-test
description: Admin の探索的テストの、サービスに固有の部分。探索的テストの Issue を進めるとき、Admin をローカルで起動してブラウザで探索するとき、探索担当のサブエージェントに Admin の起動の手順と勘所を渡すときに使う。探索担当に渡すパス、起動の手順と勘所、偽の DynamoDB とエラー履歴の投入のスクリプトを持つ。
---

# 探索的テスト (Admin)

進め方の指針 (準備、探索担当の回し方、後片付け、起票の進め方、探索担当への共通の指示) は、nagiyu-platform の [`exploratory-test`](https://github.com/nagiyu/nagiyu-platform/blob/develop/.claude/skills/exploratory-test/SKILL.md) スキルにある。nagiyu-platform を `add_repo` で足し (読み取りだけでよい)、develop ブランチのそのスキルを読んで進める。このスキルは、指針の言う「サービスのスキル」にあたる。

記号の意味は次のとおり。

- `<ROOT>`: リポジトリルート
- `<W>`: web に割り当てたポート
- `<F>`: 偽の DynamoDB に割り当てたポート
- `<SCRIPTS>`: このスキルの `scripts` の絶対パス (`<ROOT>/.claude/skills/exploratory-test/scripts`)

## 探索担当に渡すパス

| 記号 | 値 |
|---|---|
| `<web ディレクトリ>` | `<ROOT>/web` |
| `<docs ディレクトリ>` | `<ROOT>/docs` |
| `<CI ワークフロー>` | `<ROOT>/.github/workflows/check.yml` |

## 起動の手順

起動の形は、指針の共通の指示の「起動手順」の手順 3 を基本にし、ここでは「事前のビルド」と「`.env.test` に足す環境変数」だけを書く。足した環境変数は `.env.test` の値より優先される。

事前のビルド: `npm run build --workspace=@nagiyu/admin-core`

`.env.test` に `USE_IN_MEMORY_DB` が無く、足してもエラー履歴の seed 手段が無い。偽の DynamoDB に向けて履歴を投入する。`.env.test` は E2E 用に偽の DynamoDB (`http://127.0.0.1:18201`、テーブル名 `errors-e2e` / `admin-e2e`) を向いており、ダミーの AWS の鍵と VAPID の鍵も入っている。

1. 偽の DynamoDB を起動する: `FAKE_DDB_PORT=<F> node <SCRIPTS>/fake-aws/admin-fake-ddb.js` (`setsid` で起動し、グループ ID を控える)。`<F>` を 18201 以外にしたときは、手順 3 で `AWS_ENDPOINT_URL_DYNAMODB` を足して上書きする
2. 履歴を投入する: `ERROR_EVENTS_TABLE_NAME=errors-e2e FAKE_DDB_URL=http://127.0.0.1:<F> node <SCRIPTS>/fake-aws/admin-seed.js`。テーブル名は `.env.test` に揃える。既定は mapper が受け付ける値だけ (source は `application`)。範囲外の severity を 1 件入れて不正データの挙動を見るときは、`SEED_INVALID=1` を付ける。範囲外の値は、一覧 API の `unreadable` に入り、画面には警告が出る
3. web を、`.env.test` に次を足して起動する。

    ```
    AWS_ENDPOINT_URL_DYNAMODB=http://127.0.0.1:<F>   (<F> が 18201 のときは不要)
    APP_URL=http://localhost:<W>
    NEXTAUTH_URL=http://localhost:<W>
    NEXT_PUBLIC_AUTH_URL=http://localhost:3001
    ```

## 勘所

- 偽の DynamoDB は GetItem に対応していて、詳細ページと詳細 API も動く。`POST /__reset` で全テーブルを空にできる (入れ直すときに使う)。
- キー: PK=`ERROR_EVENT#<サービス>`、SK と GSI1SK=`OCCURRED#<iso>#<id>`、GSI1PK=`ERROR_EVENT_ALL`、GSI 名 `AllByOccurredAt`。
- `SKIP_AUTH_CHECK=true` のとき、ロールは `x-test-user-roles` でサーバーとクライアントのセッションの両方に効き、空のロールは表現できない (既定の admin に戻る)。
- 一覧の期間の既定は 24 時間。seed の全件を見るときは `?period=all` を付ける。
- Push の購読は headless の chromium では使えない。`addInitScript` で `PushManager.prototype.subscribe`・`getSubscription`・`permissionState` と、`Notification.permission`・`Notification.requestPermission` をモックする。購読の有無を sessionStorage に持たせると、再読み込みしても残せる。
- 登録 API は、購読の endpoint のホストを許可リストで確かめる。モックの endpoint は `https://fcm.googleapis.com/fcm/send/...` の形にする。許可外のホストだと 400 になる。
- `.env.test` の `SKIP_AUTH_CHECK=true` では、`web/src/middleware.ts` があるブランチなら、サインインへのリダイレクトと `users:read` の判定 (`/forbidden` へのリダイレクト) の両方が飛ぶ。`web/src/proxy.ts` があるブランチなら、飛ぶのはサインインへのリダイレクトだけで、`users:read` の判定は `x-test-user-roles` のロールで試せる。飛ぶ判定と、ロールが空のときの判定は、次の手順で試せる。
    - `next dev` の起動に `SKIP_AUTH_CHECK=` (空) を足す。空でも設定済みとして扱われ、`.env.test` の値で上書きされない。切り替えるときは、動いている `next dev` を止めてから起動し、試し終えたら、足さずに起動し直す。
    - セッションの Cookie を自作する。値は、`<ROOT>/node_modules/next-auth/jwt.js` を絶対パスで `import` し、`encode` に `secret` (`.env.test` の `AUTH_SECRET`)、`salt` (Cookie の名前)、`token: { sub, userId, email, name, roles }` を渡して作る。`sub` と `userId` は同じ値でよく、`roles` はロールの ID の配列にする。Cookie の名前は、`next dev` では `__Secure-authjs.session-token` (正本は nagiyu/nagiyu-nextjs の `docs/auth-config.md`)。
    - Playwright では `context.addCookies([{ name, value, url: 'https://localhost', secure: true }])` で入れると、`http://localhost:<W>` にも送られる。名前が `__Secure-` で始まるので、`secure: true` が要る。
    - ロールは `x-test-user-roles` ではなく `token` の `roles` で決まり、空の配列も使える。移り先の正しい形は、`users:read` が無いときは `docs/specs/term/permission.md`、画面を未ログインで開いたときは `docs/specs/screen/dashboard.md` と、そこが指す nagiyu/nagiyu-nextjs の `docs/auth-middleware.md` にある。
    - Cookie が無いときの移り先の Auth は動いていないので、ブラウザの遷移は失敗する。行き先は `context.request.get(url, { maxRedirects: 0 })` の `location` で見る。
- Service Worker の受信側 (`push` イベント) は、本物の `/sw-push.js` に自作のイベントを流して見る。
    - `SKIP_AUTH_CHECK=` を足さずに起動して行う。`SKIP_AUTH_CHECK=` で起動したときは、`/sw-push.js` もリダイレクトされるので、`users:read` を持つロールの Cookie が無いと登録に失敗する。
    - `/sw-push.js` は `navigator.serviceWorker.register` で登録する。`navigator.serviceWorker` ごと差し替える E2E のモック (`web/tests/e2e/support/push-mock.ts` の `mockPush`) は使わない。
    - 新しい context で Admin のページを開き、`register` を呼ぶ前に `context.waitForEvent('serviceworker')` を待ち始める (`page` の側では取れない)。
    - 取れた worker の中で `self.registration.showNotification` を差し替えてから、`self.dispatchEvent(new PushEvent('push', { data: '{"title":"T","body":"B"}' }))` のように JSON の文字列を流すと、渡した題名とオプションを見られる。headless では `grantPermissions` を使っても、worker の中では通知の許可が無いままで、差し替えないと `showNotification` が例外になる。
    - 自作のイベントでは `event.waitUntil` が `InvalidStateError` を投げる。worker の捕まらない例外として出るが、`showNotification` に渡した値は見られる。`sw-push.js` の不具合ではない。
- 一覧 API が 500 を返すと、同じ errors テーブルへ `serviceId=admin` の事象が書かれ、一覧の件数が変わる。比較の前に `POST /__reset` で消して、seed を入れ直す。
- 偽の DynamoDB の `/__log` で、GetItem と Query のキーを見られる。
- ダミーの VAPID 鍵の組は `node_modules/.bin/web-push generate-vapid-keys --json` で作れる。
- `next dev` では、サーバーの `logger.error` (読めない記録の警告など) がブラウザのコンソールにも出る。console.error を拾うときは、ブラウザ側のエラーと取り違えない。

### 勘所の足し方

探索担当が返す「このサービスを探索するときの勘所」のうち、次回の手戻りを減らすものを、この節に足す。コードや既存の E2E を読めば分かることは足さない。足すときは、探索的テストの Issue の対応として、このファイルを変える Draft の PR を出す。

## 同梱物

| パス | 内容 |
|---|---|
| `scripts/fake-aws/admin-fake-ddb.js` | Admin 用の最小の DynamoDB。起動方法、対応する API、管理用エンドポイントは先頭に書いてある |
| `scripts/fake-aws/admin-seed.js` | 偽の DynamoDB へのエラー履歴の投入 |

偽の DynamoDB は、画面の撮影 (#29) も補助のプロセスとして使う。同じものを、ここ 1 か所に持つ。
