import { config } from 'dotenv';
import { resolve } from 'path';
import type { PlaywrightTestConfig } from '@playwright/test';
import { createPlaywrightConfig } from '@nagiyu/playwright-config';

config({ path: resolve(__dirname, '.env.test') });

const base = createPlaywrightConfig({
  webServerUrl: 'http://localhost:3000/api/health',
});

// 偽の DynamoDB のポートは .env.test の接続先に一本化する。
// 起動側と接続側で別々に持つと、片方だけ変えて繋がらなくなるため
const fakeDdbEndpoint = process.env.AWS_ENDPOINT_URL_DYNAMODB;
if (!fakeDdbEndpoint) {
  throw new Error('AWS_ENDPOINT_URL_DYNAMODB が .env.test に設定されていません');
}
const fakeDdbPort = new URL(fakeDdbEndpoint).port;

const webServer = base.webServer as Exclude<
  PlaywrightTestConfig['webServer'],
  unknown[] | undefined
>;

export default {
  ...base,
  globalSetup: resolve(__dirname, 'tests/e2e/global-setup.ts'),
  // 偽の DynamoDB を先に並べる。web は起動時には読まないが、最初のリクエストから使うため
  webServer: [
    {
      command: 'node ../capture/fake-aws/admin-fake-ddb.js',
      // このスクリプトが GET で応答する管理用のパス
      url: `${fakeDdbEndpoint}/__dump`,
      // ローカルで起動したままの偽の DynamoDB を使い回せるよう、web と同じ方針にそろえる
      reuseExistingServer: webServer.reuseExistingServer,
      env: { FAKE_DDB_PORT: fakeDdbPort },
    },
    webServer,
  ],
} satisfies PlaywrightTestConfig;
