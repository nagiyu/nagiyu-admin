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

PR では `.github/workflows/check.yml` が検査を流す。

## ブランチとリリース

進め方は nagiyu-platform の [ブランチの規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/branching.md) のとおり。このリポジトリで違う点だけを書く。

- 版は、web と batch の `package.json` の `version` で、それぞれ持つ。`release/vX.Y.Z` の `X.Y.Z` は web の版にそろえる。デプロイで web のイメージと CDK に `APP_VERSION` として渡り、`/api/health` に出る版である
- develop と `integration/**` に入ると dev へ、master に入ると prod へ、`.github/workflows/deploy.yml` がデプロイする

## ライセンス

MIT と Apache-2.0 のどちらかを選んで使える (`MIT OR Apache-2.0`)。

- [MIT License](./MIT_LICENSE)
- [Apache License 2.0](./Apache_LICENSE)
