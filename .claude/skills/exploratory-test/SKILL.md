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

`.env.test` に `USE_IN_MEMORY_DB` が無く、足してもエラー履歴の seed 手段が無い。偽の DynamoDB に向けて履歴を投入する。

1. 偽の DynamoDB を起動する: `FAKE_DDB_PORT=<F> node <SCRIPTS>/fake-aws/admin-fake-ddb.js` (`setsid` で起動し、グループ ID を控える)
2. 履歴を投入する: `FAKE_DDB_URL=http://127.0.0.1:<F> node <SCRIPTS>/fake-aws/admin-seed.js`。既定は mapper が受け付ける値だけ (source は `application`)。範囲外の severity を 1 件入れて不正データの挙動を見るときは、`SEED_INVALID=1` を付ける。範囲外の値は、一覧 API の `unreadable` に入り、画面には警告が出る
3. web を、`.env.test` に次を足して起動する。

    ```
    AWS_ENDPOINT_URL_DYNAMODB=http://127.0.0.1:<F>
    AWS_REGION=us-east-1
    AWS_ACCESS_KEY_ID=fake
    AWS_SECRET_ACCESS_KEY=fake
    ERROR_EVENTS_TABLE_NAME=errors-local
    DYNAMODB_TABLE_NAME=admin-local
    APP_URL=http://localhost:<W>
    NEXTAUTH_URL=http://localhost:<W>
    NEXT_PUBLIC_AUTH_URL=http://localhost:3001
    VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY=ダミーの鍵の組 (自分で生成する)
    ```

## 勘所

- 偽の DynamoDB は GetItem に対応していて、詳細ページと詳細 API も動く。`POST /__reset` で全テーブルを空にできる (入れ直すときに使う)。
- キー: PK=`ERROR_EVENT#<サービス>`、SK と GSI1SK=`OCCURRED#<iso>#<id>`、GSI1PK=`ERROR_EVENT_ALL`、GSI 名 `AllByOccurredAt`。
- ロールは `x-test-user-roles` でサーバーとクライアントのセッションの両方に効く。空のロールは表現できず、既定の admin に戻る。
- 一覧の期間の既定は 24 時間。seed の全件を見るときは `?period=all` を付ける。
- Push は headless の chromium では使えない。`addInitScript` で `PushManager.prototype.subscribe`・`getSubscription`・`permissionState` と、`Notification.permission`・`Notification.requestPermission` をモックする。購読の有無を sessionStorage に持たせると、再読み込みしても残せる。
- 登録 API は、購読の endpoint のホストを許可リストで確かめる。モックの endpoint は `https://fcm.googleapis.com/fcm/send/...` の形にする。許可外のホストだと 400 になる。
- `.env.test` の `SKIP_AUTH_CHECK=true` では、ミドルウェアの判定 (`users:read` と `/forbidden` へのリダイレクト) がすべて飛ぶ。ローカルでは試せない。
- 一覧 API が 500 を返すと、同じ errors テーブルへ `serviceId=admin` の事象が書かれ、一覧の件数が変わる。比較の前に `POST /__reset` で消して、seed を入れ直す。
- 偽の DynamoDB の `/__log` で、GetItem と Query のキーを見られる。
- Node は 26 が要る (`.npmrc` の `engine-strict`)。コンテナの既定の node は 22 なので、`npm ci` の前に `export NVM_DIR=/opt/nvm; . /opt/nvm/nvm.sh; nvm install 26` で入れて切り替える。探索担当にも、コマンドごとに `nvm use 26` を付けるよう渡す。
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
