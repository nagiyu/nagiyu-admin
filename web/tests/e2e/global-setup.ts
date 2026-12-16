import { seedErrorEvents } from './support/seed';

/**
 * 全テストの前に、偽の DynamoDB へエラー履歴を 1 回だけ入れる。
 * 前回の実行の残りや、API の失敗で書かれた事象が混ざらないよう、先に空にする。
 */
export default async function globalSetup(): Promise<void> {
  const endpoint = process.env.AWS_ENDPOINT_URL_DYNAMODB;
  const table = process.env.ERROR_EVENTS_TABLE_NAME;
  if (!endpoint || !table) {
    throw new Error('AWS_ENDPOINT_URL_DYNAMODB と ERROR_EVENTS_TABLE_NAME が必要です');
  }
  await seedErrorEvents(endpoint, table);
}
