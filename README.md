# nagiyu-admin

Admin は、nagiyu プラットフォームの運用者が、全サービスの失敗に気づき、その中身を確かめるための窓口。エラーの履歴と Push 通知で、運用者に失敗を届ける。目的と要件は [`docs/`](./docs/) にある。

運用ルール・skill・agent・docs の正本は [nagiyu-platform](https://github.com/nagiyu/nagiyu-platform) にある。

## 構成

| 場所 | 中身 |
|---|---|
| `core/` | web と batch が共有するロジック (`@nagiyu/admin-core`)。publish しない |
| `web/` | Next.js のアプリ (`@nagiyu/admin`)。Lambda で動かす |
| `batch/` | アラームとジョブの失敗をエラーの履歴に書く Lambda と、新しいエラーを Web Push で送る Lambda (`@nagiyu/admin-batch`) |
| `infra/` | AWS CDK のアプリ。ルートとは別の npm プロジェクト |
| `capture/` | 画面の仕様 (`docs/specs/screen/`) に載せるスクリーンショットを撮る仕組み。ルートとは別の npm プロジェクト |
| `docs-site/` | `docs/` を GitHub Pages に公開する VitePress のサイト。ルートとは別の npm プロジェクト |
| `docs/` | 要件と仕様 |
| `.claude/skills/` | Claude のスキル。`exploratory-test` は探索的テストの、Admin に固有の部分 (起動の手順と勘所、偽の DynamoDB) |

core・web・batch は、ルートの `package.json` の npm workspaces で並べている。

## 開発

```sh
npm ci
npm run build --workspace=@nagiyu/admin-core  # web と batch は、ビルドした core を使う
npm run lint
npm run format:check
npm run test:coverage --workspace=@nagiyu/admin  # カバレッジがしきい値を下回ると失敗する
npm run test:e2e --workspace=@nagiyu/admin
```

core の契約テスト (`test:contract`) は、DynamoDB Local が要る。

`infra/` は `infra/` の中で `npm ci` してから、各 script を使う。

`capture/` も同じく、`capture/` の中で `npm ci` してから、各 script を使う (lint・format:check・test:coverage と、型の確かめの `npx tsc -p .`)。

PR では `.github/workflows/check.yml` が検査を流す。

## 手元での起動

手元で web を起動して画面を見る。web の E2E が使う `web/.env.test` を使い、認証の確認を飛ばして admin のロールで開き、エラーの履歴は偽の DynamoDB から読む。Auth サービスも AWS も要らない。「開発」のとおり、ルートで `npm ci` し、core を先にビルドしておく。

偽の DynamoDB と web は動かしたままにするので、ターミナルを分ける。コマンドはすべてルートで流す。

```sh
# ターミナル 1: 偽の DynamoDB
node capture/fake-aws/admin-fake-ddb.js
```

```sh
# ターミナル 2: 偽の DynamoDB が起動したら、エラーの履歴を投入する (テーブル名は web/.env.test と同じ)
ERROR_EVENTS_TABLE_NAME=errors-e2e node .claude/skills/exploratory-test/scripts/fake-aws/admin-seed.js
```

```sh
# ターミナル 2: web を起動する
env -u AWS_PROFILE -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN -u AWS_ENDPOINT_URL_DYNAMODB \
  NODE_ENV=development DOTENV_CONFIG_PATH=.env.test NODE_OPTIONS="--require dotenv/config" \
  npm run dev --workspace=@nagiyu/admin
```

ログに出る URL (既定は `http://localhost:3000`) を開くと、ダッシュボードと、エラー履歴の一覧と詳細が見られる。

- ダッシュボードを開くだけなら、偽の DynamoDB の起動と履歴の投入は要らない
- `env -u` で、手元のシェルにある AWS の認証と接続先の変数を外す。`.env.test` は設定済みの環境変数を上書きしないので、残っていると、手元の認証や接続先が使われることがある
- `NODE_ENV=development` も、設定済みなら上書きされないことを使って、`.env.test` の `NODE_ENV=test` の代わりに渡す
- `DOTENV_CONFIG_PATH` のパスは、`web/` を基準に読まれる (npm が `web/` で `next dev` を動かすため)。ルートで流すときも、`web/.env.test` とは書かない
- 履歴は偽の DynamoDB のメモリにあり、止めると消える。偽の DynamoDB を起動し直したら、履歴も投入し直す (web は動かしたまま、別のターミナルで流せばよい)。偽の DynamoDB を起動し直さずに投入し直すと、履歴が重なる
- 投入する履歴の中身は、`.claude/skills/exploratory-test/scripts/fake-aws/admin-seed.js` の先頭にある
- 画面を見るときの勘所は、`.claude/skills/exploratory-test/SKILL.md` の「勘所」にある

## 画面の撮影

`docs/images/screen/` の画像は、手で撮らず、`capture/` で撮る。web をビルドして起動し、偽の DynamoDB に入れたエラーの履歴と差し替えた API の応答で状態を作って、スマホと PC の幅で撮る。web を動かすため、ルートと `capture/` の両方で `npm ci` が要り、core を先にビルドしておく。

```sh
npm ci
npm run build --workspace=@nagiyu/admin-core
cd capture
npm ci
npm run capture                     # 全部の画面を撮り直す
npm run capture -- --screen errors  # 画面を絞る (繰り返して複数指定できる)
```

| 環境変数 | 使いどころ |
|---|---|
| `CAPTURE_OUT_DIR` | 出力先を変える。撮り直して差分が出ないかを、今の画像と比べるとき |
| `CAPTURE_BASE_URL` | web を起動せず、その URL を撮る。シナリオを試すとき |
| `CAPTURE_CHROMIUM_PATH` | Playwright の版に合うブラウザが無い環境で、ほかの Chromium を使う |

- 画面と状態は `capture/src/service.ts`、データは `capture/src/admin-data.ts` にある。状態を足したら、画面の仕様の「画面の見た目」にも同じ名前で足す
- admin はエラーの履歴を DynamoDB から読み、インメモリの DB への切り替えを持たない。撮影では、偽の DynamoDB (`capture/fake-aws/admin-fake-ddb.js`) を補助のプロセスとして起動し、web をそこへ向ける。web の E2E (`web/tests/e2e/`) も同じスクリプトを使い、`web/playwright.config.ts` が起動して `globalSetup` が履歴を投入する
- ファイル名は `<画面>-<状態>-<端末>.png` で、画面の名前は `docs/specs/screen/` の文書の名前にそろえる
- 同じ環境なら同じ画像になるよう、見た目を固定している。ブラウザの版やフォントが違うと、文字の幅が変わって、折り返しの位置がずれることがある。差分が出たら、画面を変えたせいか、環境のせいかを分けてから載せる

## docs のサイト

`docs/` の文書は、`develop` と `integration/**` に入ると、`.github/workflows/docs-pages-deploy.yml` が https://nagiyu.github.io/nagiyu-admin/ に公開する。手元で見るときは、`docs-site/` で依存を入れて開く。

```sh
cd docs-site
npm ci
npm run dev
```

文書は `docs/layout.json` の配置のどれかに置く。当たらない場所に置くと、PR の検査とサイトのビルドが落ちる。

## ブランチとリリース

進め方は nagiyu-platform の [ブランチの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/branching.md) のとおり。このリポジトリで違う点だけを書く。

- 版は、web と batch の `package.json` の `version` で、それぞれ持つ。`release/vX.Y.Z` の `X.Y.Z` は web の版にそろえる。デプロイで web のイメージと CDK に `APP_VERSION` として渡り、`/api/health` に出る版である
- develop と `integration/**` に入ると dev へ、master に入ると prod へ、`.github/workflows/deploy.yml` がデプロイする

## ライセンス

MIT と Apache-2.0 のどちらかを選んで使える (`MIT OR Apache-2.0`)。

- [MIT License](./MIT_LICENSE)
- [Apache License 2.0](./Apache_LICENSE)
