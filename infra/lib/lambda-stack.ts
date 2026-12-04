import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { getSelfMonitoringTopicName } from './self-monitoring-topic';
import { LambdaStackBase, LambdaStackBaseProps, getServiceUrl } from '@nagiyu/infra-common';

export interface LambdaStackProps extends cdk.StackProps {
  environment: string;
  /**
   * アプリケーションのバージョン番号
   *
   * Lambda環境変数 APP_VERSION に設定されます。
   * 省略時のデフォルト値: '1.0.0'
   *
   * GitHub Actionsでは package.json から自動的に抽出され、
   * process.env.APP_VERSION 経由で渡されます。
   */
  appVersion?: string;
}

/**
 * Admin サービス用の Lambda スタック
 */
export class LambdaStack extends LambdaStackBase {
  constructor(scope: Construct, id: string, props: LambdaStackProps) {
    const { environment, appVersion = '1.0.0', ...stackProps } = props;

    // CDK context から secrets を取得
    // 未指定の場合はプレースホルダーを使用（deploy ジョブで実際の値に更新される）
    const nextAuthSecret = scope.node.tryGetContext('nextAuthSecret') || 'PLACEHOLDER';
    const vapidPublicKey = scope.node.tryGetContext('vapidPublicKey') || 'PLACEHOLDER';
    const vapidPrivateKey = scope.node.tryGetContext('vapidPrivateKey') || 'PLACEHOLDER';

    // Auth サービスの URL
    const authUrl = getServiceUrl('auth', environment as 'dev' | 'prod');

    // Admin サービスの URL (自分自身)
    const adminUrl = getServiceUrl('admin', environment as 'dev' | 'prod');

    const additionalPolicyStatements = [
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'dynamodb:PutItem',
          'dynamodb:GetItem',
          'dynamodb:Scan',
          'dynamodb:DeleteItem',
          'dynamodb:Query',
        ],
        resources: [
          `arn:aws:dynamodb:*:*:table/nagiyu-admin-main-${environment}`,
          `arn:aws:dynamodb:*:*:table/nagiyu-admin-main-${environment}/index/*`,
        ],
      }),
      // 共通エラーイベントテーブルへの読み取り権限（/errors UI / API 用）+
      // アプリ層の自己監視（reportErrorEvent）のための書き込み権限
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem'],
        resources: [
          `arn:aws:dynamodb:*:*:table/nagiyu-error-events-${environment}`,
          `arn:aws:dynamodb:*:*:table/nagiyu-error-events-${environment}/index/*`,
        ],
      }),
    ];

    const baseProps: LambdaStackBaseProps = {
      ...stackProps,
      serviceName: 'admin',
      environment: environment as 'dev' | 'prod',
      lambdaConfig: {
        // CloudFormation 管理外の同名ロググループが既にあり、LogGroup を作ると名前が衝突するため
        // 既存のものを引き継ぐ。この関数が既存だから付けているもので、新しい関数では付けない。
        adoptExistingLogGroup: true,
        memorySize: 512,
        timeout: 30,
        environment: {
          NODE_ENV: environment,
          // NAGIYU_ENV: 共通ライブラリ (`@nagiyu/nextjs`) が、NextAuth の Cookie のドメインと名前を
          // dev / prod で切り替えるために読む。NODE_ENV は Next.js のビルド時に 'production' へ
          // 静的置換されるため、デプロイ後の dev/prod 判定には使えない。未設定は prod 扱いになる。
          NAGIYU_ENV: environment,
          APP_VERSION: appVersion,
          DYNAMODB_TABLE_NAME: `nagiyu-admin-main-${environment}`,
          // 共通エラーイベントテーブル（/errors UI / API で読み取り）
          ERROR_EVENTS_TABLE_NAME: `nagiyu-error-events-${environment}`,
          // NextAuth v5 で使用される環境変数
          AUTH_SECRET: nextAuthSecret,
          // 自サービスのベース URL（callbackUrl 生成などに使用）
          APP_URL: adminUrl,
          // Auth サービスの URL（OAuth 認証のリダイレクト先）
          NEXT_PUBLIC_AUTH_URL: authUrl,
          VAPID_PUBLIC_KEY: vapidPublicKey,
          VAPID_PRIVATE_KEY: vapidPrivateKey,
        },
      },
      additionalPolicyStatements,
      enableFunctionUrl: true,
      functionUrlCorsConfig: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.ALL],
        allowedHeaders: ['*'],
      },
    };

    super(scope, id, baseProps);

    // SNS 署名が正しくても送信元トピックは任意のため、
    // /api/notify/sns は自己監視トピックからのメッセージだけを受け付ける。
    // ARN はスタックの env から組み立てるため、super の後でしか設定できない
    this.lambdaFunction.addEnvironment(
      'SNS_ALLOWED_TOPIC_ARN',
      this.formatArn({
        service: 'sns',
        resource: getSelfMonitoringTopicName(environment),
      })
    );
  }
}
