/**
 * 一覧と詳細の間の戻りリンクの単体テスト
 */
import { buildErrorsListHref, resolveBackHref } from '@/lib/errors/back-href';

describe('buildErrorsListHref', () => {
  it('serviceId と cursor が無ければ period だけを付ける', () => {
    expect(buildErrorsListHref({ period: '24h' })).toBe('/errors?period=24h');
  });

  it('serviceId と cursor があれば付ける', () => {
    expect(buildErrorsListHref({ serviceId: 'stock-tracker', period: '7d', cursor: 'abc' })).toBe(
      '/errors?serviceId=stock-tracker&period=7d&cursor=abc'
    );
  });

  it('値は URL エンコードする', () => {
    expect(buildErrorsListHref({ serviceId: 'a b&c', period: 'all' })).toBe(
      '/errors?serviceId=a+b%26c&period=all'
    );
  });

  it('cursor が null や空なら付けない', () => {
    expect(buildErrorsListHref({ period: 'all', cursor: null })).toBe('/errors?period=all');
    expect(buildErrorsListHref({ period: 'all', cursor: '' })).toBe('/errors?period=all');
  });
});

describe('resolveBackHref', () => {
  it.each(['/errors', '/errors?period=7d', '/errors?serviceId=x&period=all&cursor=abc'])(
    '一覧の URL (%s) はそのまま使う',
    (back) => {
      expect(resolveBackHref(back)).toBe(back);
    }
  );

  it.each([
    undefined,
    null,
    '',
    '/dashboard',
    '/errorsx',
    '/errors/evt-1',
    '//evil.example.com',
    '//evil.example.com/errors?x=1',
    'https://evil.example.com/errors',
    'errors?x=1',
    ['/errors?a=1', '/errors?b=2'],
  ])('一覧の URL でない値 (%j) は /errors にする', (back) => {
    expect(resolveBackHref(back)).toBe('/errors');
  });
});
