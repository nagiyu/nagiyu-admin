import { auth } from './auth';
import { createAuthMiddleware } from '@nagiyu/nextjs/middleware';

/**
 * Admin サービスのプロキシ (Next.js の proxy)
 *
 * Auth サービスから発行された JWT を検証し、`users:read` permission を持つ
 * ロール (admin / user-manager) のユーザーのみアクセスを許可する。未認証ユーザーは
 * Auth サービスのサインインページへリダイレクトする。認証済みでも permission がない場合、
 * ページは元のパスを from に付けて /forbidden へリダイレクトする (createAuthMiddleware の既定)。
 * `/api` は matcher で除外しており、各 API ルートが自身で権限を判定する。
 *
 * 開発・テスト環境 (SKIP_AUTH_CHECK=true) では Auth サービスによる認証を飛ばすが、
 * 権限の判定はテストユーザーのロール (ヘッダ `x-test-user-roles` → TEST_USER_ROLES → 既定ロール) で行う。
 */
export default auth(
  createAuthMiddleware({
    getSignInBaseUrl: () => process.env.NEXT_PUBLIC_AUTH_URL || process.env.NEXTAUTH_URL,
    requiredPermission: 'users:read',
    // /forbidden は権限なしページのリダイレクト先。権限判定の対象にするとリダイレクトがループする。
    publicPaths: ['/forbidden'],
    // getSession() と同じ既定ロールにしないと、テストユーザーのロールの解決がセッションと食い違う。
    defaultRoles: ['admin'],
  })
);

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
