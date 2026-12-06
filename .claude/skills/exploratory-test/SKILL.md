---
name: exploratory-test
description: Admin の探索的テストを回す。探索的テストの Issue を進めるとき、Admin をローカルで起動してブラウザで探索するとき、探索担当のサブエージェントに Admin の起動の手順と勘所を渡すときに使う。Admin の起動の手順と勘所、偽の DynamoDB とエラー履歴の投入のスクリプトを同梱している。
---

# 探索的テスト (Admin)

探索的テストの進め方の指針 (探索担当の回し方、後片付け、起票のルール、探索担当への共通の指示) は、nagiyu-platform の `exploratory-test` スキルにある。このスキルには、Admin に固有の部分 (起動の手順と勘所、偽の DynamoDB) だけを持つ。

## 指針の読み方

nagiyu-platform を `add_repo` で足し (読み取りだけでよい)、develop ブランチの次を読む。

- `.claude/skills/exploratory-test/SKILL.md`: オーケストレーターの手順
- `.claude/skills/exploratory-test/references/explorer-instructions.md`: 探索担当に渡す共通の指示

指針の中の「`references/services.md` の担当サービスの節」は、このファイルの「起動の手順」と「勘所」に読み替える。探索担当には、共通の指示に続けて、この 2 つの節を貼る。

指針は、全サービスを nagiyu-platform で起動する前提で書いてある。このリポジトリでは、次のように読み替える。

| 指針の書き方 | このリポジトリ |
|---|---|
| `<リポジトリルート>/services/<サービス名>/web` | `<ROOT>/web` |
| `docs/services/<サービス名>/` | `<ROOT>/docs/` |
| `.github/workflows/<サービス名>-verify.yml` | `<ROOT>/.github/workflows/check.yml` |
| `.claude/skills/playwright-setup/scripts/install.sh` | 使わない。コンテナに入っている chromium を、`require('<ROOT>/node_modules/@playwright/test')` の `chromium` で使う |
| 同じサービス内のパッケージのビルド | `npm run build --workspace=@nagiyu/admin-core` |
| 偽の AWS サーバー (`scripts/fake-aws/`) | このスキルの `scripts/fake-aws/` |

## 起動の手順

記号の意味は次のとおり。

- `<W>`: web に割り当てたポート
- `<F>`: 偽の DynamoDB に割り当てたポート
- `<ROOT>`: リポジトリルート
- `<SCRIPTS>`: このスキルの `scripts` の絶対パス (`<ROOT>/.claude/skills/exploratory-test/scripts`)

起動の形は、共通の指示の「起動手順」の手順 3 を基本にし、ここでは「`.env.test` に足す環境変数」と「事前のビルド」だけを書く。足した環境変数は `.env.test` の値より優先される。

`.env.test` に `USE_IN_MEMORY_DB` が無く、足してもエラー履歴の seed 手段が無い。偽の DynamoDB に向けて履歴を投入する。

1. 偽の DynamoDB を起動する: `FAKE_DDB_PORT=<F> node <SCRIPTS>/fake-aws/admin-fake-ddb.js` (`setsid` で起動し、グループ ID を控える)
2. 履歴を投入する: `FAKE_DDB_URL=http://127.0.0.1:<F> node <SCRIPTS>/fake-aws/admin-seed.js`。既定は mapper が受け付ける値だけ (source は `application`)。範囲外の severity を 1 件入れて不正データの挙動を見るときは、`SEED_INVALID=1` を付ける。範囲外の値が 1 件でもあると、一覧 API は全件 500 になる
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
- Push は headless の chromium では使えない。`PushManager.prototype.subscribe` を `addInitScript` でモックする。
- 一覧 API が 500 を返すと、同じ errors テーブルへ `serviceId=admin` の事象が書かれ、一覧の件数が変わる。比較の前に `POST /__reset` で消して、seed を入れ直す。
- 偽の DynamoDB の `/__log` で、GetItem と Query のキーを見られる。

### 勘所の足し方

探索担当は、報告の最後に「このサービスを探索するときの勘所」を返す。オーケストレーターは、その中で次回の探索担当の手戻りを減らすものを、この節に足す。コードや既存の E2E を読めば分かることは足さない。

足すときは、探索的テストの Issue の対応として、このファイルを変える Draft の PR を出す。

## 同梱物

| パス | 内容 |
|---|---|
| `scripts/fake-aws/admin-fake-ddb.js` | Admin 用の最小の DynamoDB。起動方法、対応する API、管理用エンドポイントは先頭に書いてある |
| `scripts/fake-aws/admin-seed.js` | 偽の DynamoDB へのエラー履歴の投入 |

偽の DynamoDB は、画面の撮影 (#29) も補助のプロセスとして使う。同じものを、ここ 1 か所に持つ。
