---
sources:
  - infra/lib/secrets-stack.ts
  - infra/lib/lambda-stack.ts
  - infra/lib/batch-lambda-stack.ts
  - .github/workflows/deploy.yml
  - web/src/app/api/notify/vapid-key/route.ts
  - core/src/notify/web-push-sender.ts
  - web/src/components/notify/NotifyButton.tsx
sources_hash: 5e12dd0add19690e11cf4898446f614b29b1de442cfbc676c050126e5f39ee9c
---

# シークレット

Web Push の VAPID 鍵を持つ Secrets Manager のシークレット。値は、デプロイのときに読まれ、Web と stream-handler の Lambda の環境変数に入る。

## リソース

| 名前 | 種類 | 用途 | スタック |
|---|---|---|---|
| `nagiyu-admin-vapid-{env}` | Secrets Manager のシークレット | Web Push の VAPID 鍵のペア | `NagiyuAdminInfra{Env}` |

`{env}` は `dev` か `prod`、`{Env}` は `Dev` か `Prod`。タグは `Application` が `nagiyu`、`Service` が `admin`、`Environment` が環境名。

`AUTH_SECRET` は Auth が作るシークレットを読むだけで、Admin では作らない ([Auth のシークレット](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/services/auth/specs/resource/secrets.md)、[認証の規約](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/rules/authentication.md))。

## 設定値

| 項目 | 値 |
|---|---|
| 値の形 | JSON `{"publicKey": "...", "privateKey": "..."}` |
| 作られたときの値 | 公開鍵・秘密鍵とも `REPLACE_ME`。実際の鍵で上書きする (下の「手順」) |

- 環境ごとに別の鍵を使う
- Web と、バッチの stream-handler ([バッチの実行環境](./batch-runtime.md)) が、同じ鍵を使う。Web が返す公開鍵で作られた購読に、stream-handler が別の鍵で送ることになり、Push が届かなくなるため

## 環境変数

シークレットの値は、デプロイのワークフロー (`.github/workflows/deploy.yml`) が Secrets Manager から読み、CDK の context で渡す。実行中の Lambda は Secrets Manager を読まない。

| シークレットの値 | CDK の context | 環境変数 |
|---|---|---|
| `publicKey` | `vapidPublicKey` | `VAPID_PUBLIC_KEY` ([Web](./web-runtime.md)、[stream-handler](./batch-runtime.md)) |
| `privateKey` | `vapidPrivateKey` | `VAPID_PRIVATE_KEY` ([Web](./web-runtime.md)、[stream-handler](./batch-runtime.md)) |

- context が渡されないときは、仮の値 `PLACEHOLDER` が入る
- 値を変えたら、Admin を再デプロイしないと動いている Lambda に届かない
- 公開鍵は、ブラウザが購読を作るときに要るので、Web が `/api/notify/vapid-key` で返す。秘密鍵は返さない

## 理由

- VAPID 鍵をシークレットに置くのは、秘密鍵をコードやリポジトリに置かないため。公開鍵はブラウザに渡すので隠す必要はないが、対になる鍵として同じシークレットで持つ。秘密鍵を持つのはサーバー (Web と stream-handler) だけで、ブラウザには出さない
- デプロイのワークフローは、`infrastructure-base` ジョブで先に Infra スタック (シークレットを含む) を作り、`infrastructure-app` ジョブがシークレットを読む。`infrastructure-app` ジョブが読む前にシークレットがあることを保証し、初回のデプロイで読み取りが失敗しないようにするため

## 手順

AWS CLI は、環境ごとに `--profile nagiyu-dev` か `--profile nagiyu-prod` を付ける。

### Admin を再デプロイする

値を環境変数へ反映するために、`.github/workflows/deploy.yml` を手動実行する。入力は `environment` (`dev` か `prod`) と `mode` (`deploy`)。dev では、ロックの持ち主にする PR 番号 (`pr-number`) も渡す ([デプロイ先](../deploy.md#dev-のロック))。手動実行は、`--ref` で指したブランチのコードをそのままデプロイするので、ブランチを必ず指定する。

| 環境 | `--ref` | 理由 |
|---|---|---|
| prod | `master` | 既定の `develop` から流すと、`develop` のまだリリースしていない資材が本番に出るため |
| dev | 今 dev に載っている資材のブランチ (ロックの置き場の `nagiyu-admin/current` の `branch`) | 既定の `develop` から流すと、`integration/**` の版が載っているときに、その版を上書きするため |

```bash
gh workflow run deploy.yml --ref master -f environment=prod -f mode=deploy
gh workflow run deploy.yml --ref <dev に載っているブランチ> -f environment=dev -f mode=deploy -f pr-number=<そのブランチのロックの PR 番号>
```

### VAPID 鍵を入れる・作り直す

初回のデプロイでは、シークレットが `REPLACE_ME` で作られる。実際の鍵で上書きしてから、Admin を再デプロイする。

1. 鍵のペアを作る。Tools の VAPID キー生成画面 (https://tools.nagiyu.com/vapid-generator) で作る (`publicKey` と `privateKey` を返すので、そのままシークレットの値に使える)。コマンドで作るときは、`web-push` を `--json` 付きで使う。`{"publicKey":"...","privateKey":"..."}` の形で出るので、そのままシークレットの値に使える

    ```bash
    npx web-push generate-vapid-keys --json
    ```

2. シークレットの値を上書きする

    ```bash
    aws secretsmanager put-secret-value \
        --secret-id nagiyu-admin-vapid-{env} \
        --secret-string '{"publicKey":"<公開鍵>","privateKey":"<秘密鍵>"}' \
        --region us-east-1 --profile nagiyu-{env}
    ```

3. Admin を再デプロイする ([Admin を再デプロイする](#admin-を再デプロイする))。値はデプロイのときに環境変数へ入るので、上書きしただけでは Lambda に届かない
4. 確かめる。購読を作り直したブラウザ (「通知を無効にする」で取り消してから) で「通知を有効にする」を押し、エラーを 1 件起こして Push が届くことを見る。届かないときは、再デプロイを忘れていないか (Lambda の `VAPID_PUBLIC_KEY` が `REPLACE_ME` や `PLACEHOLDER` のままではないか) と、ブラウザの購読が古い鍵のままではないかを見る

鍵を作り直すときは、既存の購読の扱いに注意する。

- 購読はブラウザが公開鍵を指定して作る。送信が拒否された購読を無効と判定して消す条件は nagiyu/nagiyu-common の `docs/web-push.md` にある。無効と判定されない失敗は購読を残し、警告ログに出す
- 鍵が合わない送信にどの応答が返るかは、Push サービスが決める。無効と判定される応答でなければ、古い購読は残ったまま、通知が届かない
- 「通知を有効にする」は、ブラウザに購読が残っていればそれを使い回し、新しい公開鍵では作り直さない。ブラウザに購読があるあいだ、ボタンは「通知を無効にする」になる ([Push 購読の経路](../flow/push-subscription.md))。鍵を変えたあとに通知を受けたいブラウザは、「通知を無効にする」で購読を取り消してから、「通知を有効にする」を押し直す
