---
sources:
  - infra/bin/app.ts
  - infra/lib/cloudfront-stack.ts
  - infra/lib/github-actions-stack.ts
  - .github/workflows/deploy.yml
sources_hash: acdd2db55e2efdfafaac5ef4a0fc0c8d170d5020cc787db91ef765bc4458de84
---

# Admin のデプロイ先

Admin は、Web アプリ (Lambda の Function URL を CloudFront で配信) と、アラームの取り込みと通知を行うバッチ Lambda を AWS に載せる。dev と prod の両方にデプロイする。

## ホスト名

| 環境 | ホスト名 |
|---|---|
| dev | `admin.dev.nagiyu.com` |
| prod | `admin.nagiyu.com` |

DNS レコードは、dev は CloudFront の基底スタックが、prod は shared の CNAME が作る。詳しくは nagiyu-platform の [DNS レコードの作り方](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/deploy.md#dns-レコードの作り方) を参照。

## スタック

`infra/bin/app.ts` が、次の順に作る。環境は CDK の context `env` (既定は `dev`) で決まり、`{Env}` は `Dev` または `Prod`。dev と prod は別の AWS アカウントにある。

| 順 | スタック | 役割 | 含むリソース |
|---|---|---|---|
| 1 | `NagiyuAdminECR{Env}` | Web アプリのイメージの置き場 | ECR リポジトリ |
| 2 | `NagiyuAdminLambda{Env}` | Web アプリの実行 | Lambda (Function URL つき) |
| 3 | `NagiyuAdminInfra{Env}` | データと通知の基盤 | SNS トピック、DynamoDB テーブル、Secrets Manager のシークレット ([シークレット](./resource/secrets.md)) |
| 4 | `NagiyuAdminBatchECR{Env}` | バッチ Lambda のイメージの置き場 | ECR リポジトリ |
| 5 | `NagiyuAdminBatchLambda{Env}` | アラームの取り込みと通知 | Lambda、SQS キュー |
| 6 | `NagiyuAdminSelfMonitoring{Env}` | バッチ系の自己監視 | CloudWatch アラーム |
| 7 | `NagiyuAdminCloudFront{Env}` | Web アプリの配信 | CloudFront、Route53 の ALIAS (dev のみ) |
| 8 | `NagiyuAdminGitHubActions{Env}` | このリポジトリの GitHub Actions が AWS に入るためのロール | IAM ロール (dev のアカウントは `nagiyu-admin-github-actions-dev` と `-pr`、prod のアカウントは `-prod`) |

CloudFront のスタックは `us-east-1` に固定する (CloudFront の制約)。ほかのスタックのリージョンは、環境変数 `CDK_DEFAULT_REGION` で、未設定なら `us-east-1`。

### GitHub Actions のロール

ロールは、同じ名前の GitHub Environment (`dev` / `prod`) のジョブか、PR のジョブ (`-pr`) だけが引き受けられる。権限は、デプロイが実際に使う操作を、このサービスの資材に絞っている。どのロールにも同じ権限が付く。

| 権限 | 使うところ |
|---|---|
| CDK の bootstrap のロール (`cdk-hnb659fds-*`) の引き受け | `cdk diff` と `cdk deploy` |
| `nagiyu-admin-ecr-{env}` と `nagiyu-admin-batch-ecr-{env}` への push (push の最後に確かめるマニフェストの読み取りを含む) と、ECR のログイン | イメージの push |
| `nagiyu-auth-nextauth-secret-{env}`、`nagiyu-admin-vapid-{env}` の `secretsmanager:GetSecretValue` | `cdk diff` と `cdk deploy` に渡す context |
| `NagiyuAdmin*` のスタックの `cloudformation:DescribeStacks` | スタックの出力の読み取り |
| タグ `Service` が `admin`、`Environment` が環境名の CloudFront のディストリビューションの `cloudfront:CreateInvalidation` と `cloudfront:GetInvalidation` | 今のデプロイでは使わない (外すのは別に扱う) |
| public ECR のログイン | イメージのビルド (ベースイメージの pull) |

自分の資材の外に及ぶのは、auth の NextAuth のシークレットの読み取りだけである。CloudFront の権限をディストリビューションの ID ではなくタグで絞るのは、ロールのスタックが CloudFront のスタックから独立していて、ID を引けないためである。

ロールができるまで CI は AWS に入れないため、スタックを最初に作るときは、合成したテンプレートを人が CloudFormation の画面から上げる。

CDK の bootstrap は、デプロイでは行わない。ロールは bootstrap のロールを引き受けるだけで、bootstrap のスタックを作る権限を持たない。

## デプロイの流れ

`.github/workflows/deploy.yml` が行う。

| 項目 | 内容 |
|---|---|
| トリガー | develop・`integration/**`・master への push (文書と docs のサイト・テスト・検査と docs の公開のワークフロー・画面の撮影の仕組みなど、デプロイする資材に関わらないものだけの変更では走らない)。手動実行 (環境と、差分を見るだけ (`diff`) かデプロイまで行う (`deploy`) かを選ぶ。dev へデプロイするときは、対象の PR 番号と、ロックを持ち越すかを渡す。デプロイせずにロックを持ち越しに付け替えるだけ (`hold-only`) も選べる) |
| デプロイ先の環境 | 手動実行は選んだ環境。master への push は prod、それ以外の push は dev |
| AWS の認証 | デプロイ先の環境と同じ名前の GitHub Environment の変数 `AWS_ROLE_ARN` のロール |
| 並行実行 | 環境ごとに直列化する。実行中の run は止めず、待機中は最新だけ残す。dev のロックの判定と書き込みも、この直列化の中で行う |
| dev の排他 | dev へのデプロイは、ロックで、ほかのブランチのデプロイと排他する (下の「dev のロック」) |
| イメージのタグ | コミットの SHA。web と batch で同じ |
| 版 | web の `package.json` の `version`。web のイメージのビルドと、CDK に渡す `APP_VERSION` に使う |

```mermaid
flowchart TD
    A[diff<br/>dev のロック・全スタックの差分] --> B[infrastructure-base<br/>ロール・ECR 2 つ・Infra]
    B --> C[build<br/>web と batch のイメージ]
    C --> D[infrastructure-app<br/>全スタック]
    D --> E[verify<br/>ヘルスチェック]
```

| ジョブ | 内容 |
|---|---|
| `diff` | dev へデプロイするときは、先にロックを取る (下の「dev のロック」)。シークレットを取り出し、全スタックの `cdk diff` をログに残す。手動実行で `diff` を選んだときは、ここで終わる |
| `infrastructure-base` | ロール・Web の ECR・バッチの ECR・Infra のスタックをデプロイする。ロールに足した権限が、同じ実行の後続のジョブから効くよう、ロールのスタックを先に置く。Infra は、後のジョブが読むシークレットを持つ |
| `build` | ECR のスタックの出力からリポジトリを取り出し、web と batch のイメージを並行してビルドして push する |
| `infrastructure-app` | シークレットを取り出し、全スタックをデプロイする (`--all`) |
| `verify` | CloudFront のスタックの出力からディストリビューションのドメイン名を取り出し、そのドメインの `/api/health` が 200 を返すまで確かめる。キャッシュは削除しない。CloudFront のキャッシュポリシーは共通基盤の既定の `CACHING_DISABLED` で、何もキャッシュしていないためである。dev では、載せたブランチとコミットを、ロックの置き場の `nagiyu-admin/current` に書く |

シークレットの値は、CDK の context で渡す ([シークレット](./resource/secrets.md#環境変数))。渡さないと仮の値 `PLACEHOLDER` で合成される。

### dev のロック

dev へのデプロイ (push と、手動実行の `deploy`) では、`diff` の初めに nagiyu-workflows の dev のロックの部品を呼ぶ。ロックの置き場は dev のアカウントの S3 バケット `nagiyu-dev-lock` で、キーの形と部品の振る舞いは [nagiyu-workflows の dev のロック](https://github.com/nagiyu/nagiyu-workflows/blob/develop/docs/dev-lock.md) にある。手動実行の `diff` と、prod へのデプロイでは、ロックを使わない。

| 場面 | 振る舞い |
|---|---|
| push で、先頭のコミットをマージコミットに持つ PR を引けない | デプロイせずに、成功で終わる (`diff` の後続のジョブは走らない) |
| ほかのブランチのロックがある | 持ち主を警告に出し、差分を取らずに `diff` が成功で終わる。後続のジョブは走らず、デプロイしない。ロックが消えたら、手動実行で流し直す |
| 手動実行 | 渡した PR 番号をロックの持ち主にし、実行したブランチの最新を載せる。持ち越しを選ぶと、ロックのキーを `pr-{PR 番号}.hold` にする |
| 手動実行で `hold-only` を選ぶ | `mode` によらず、デプロイも差分も行わずに、渡した PR 番号のロックを `pr-{PR 番号}.hold` に付け替える。その PR のロックが無いときと、環境に prod を選んだときは、失敗する |
| develop で走る | ロックを取る前に、マージ元の integration のロックを、持ち越しを含めてすべて消す |

ロックへの読み書きは、dev のロール (`nagiyu-admin-github-actions-dev`) で行う。権限はロックのバケットのポリシーが与えるので、ロールのスタックには足さない ([dev のロックの置き場](https://github.com/nagiyu/nagiyu-shared-infra/blob/develop/docs/specs/resource/dev-lock.md))。
