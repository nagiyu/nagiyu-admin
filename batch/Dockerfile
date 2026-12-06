# Multi-stage build for Admin Batch Lambda (alarm-ingest, stream-handler)
# AWS Lambda 公式 Node.js 26 ベースイメージを使用

FROM public.ecr.aws/lambda/nodejs:26 AS base

# ビルドステージ
FROM base AS builder
WORKDIR /app

# モノレポ全体の package.json とソースをコピー
COPY package*.json .npmrc ./
COPY core ./core/
COPY web ./web/
COPY batch ./batch/

# 依存関係をインストール（ソースコード存在下で実行）
RUN npm ci

# admin-core → admin-batch の順にビルド
RUN npm run build --workspace=@nagiyu/admin-core
RUN npm run build --workspace=@nagiyu/admin-batch

# 実行ステージ
FROM base AS runner
WORKDIR ${LAMBDA_TASK_ROOT}

ENV NODE_ENV=production

# モノレポのルート node_modules をコピー（ホイスティング対応）
COPY --from=builder /app/node_modules ./node_modules

# 必要なビルド成果物と package.json をコピー
COPY --from=builder /app/package*.json ./

# Admin Core
COPY --from=builder /app/core/package*.json ./core/
COPY --from=builder /app/core/dist ./core/dist

# Admin Batch
COPY --from=builder /app/batch/package*.json ./batch/
COPY --from=builder /app/batch/dist ./batch/dist

# Lambda ハンドラーは CDK 側で個別の `cmd` で上書きする
# - alarm-ingest:    batch/dist/src/alarm-ingest.handler
# - stream-handler:  batch/dist/src/stream-handler.handler
CMD ["batch/dist/src/alarm-ingest.handler"]
