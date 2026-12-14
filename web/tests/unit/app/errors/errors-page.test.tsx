import { InvalidInputError } from '@nagiyu/common';
import { render, screen, within } from '@testing-library/react';
import ErrorsListPage from '@/app/(protected)/errors/page';
import { createErrorEventReader } from '@nagiyu/admin-core';
import { getSession } from '@/lib/auth/session';

jest.mock('@nagiyu/aws', () => ({
  getDynamoDBDocumentClient: jest.fn(),
}));

jest.mock(
  '@nagiyu/admin-core',
  () => ({
    createErrorEventReader: jest.fn(),
  }),
  { virtual: true }
);

jest.mock('@/lib/auth/session', () => ({
  getSession: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
}));

// 期間セレクトは検証の関心外 (クライアント側の挙動) なのでスタブ化する
jest.mock('@/components/errors/PeriodFilterSelect', () => ({
  __esModule: true,
  default: () => <div>PeriodFilterSelectMock</div>,
}));

const mockCreateErrorEventReader = createErrorEventReader as jest.MockedFunction<
  typeof createErrorEventReader
>;
const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;

const sampleEvent = {
  eventId: 'evt-1',
  serviceId: 'stock-tracker',
  source: 'cloudwatch-alarm',
  severity: 'error',
  title: '正常な記録',
  message: 'メッセージ',
  context: '{}',
  occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
};

describe('ErrorsListPage', () => {
  const mockList = jest.fn();

  const renderPage = async (searchParams: Record<string, string> = {}) => {
    const element = await ErrorsListPage({ searchParams: Promise.resolve(searchParams) });
    render(element as React.ReactElement);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.USE_IN_MEMORY_DB = 'true';
    mockGetSession.mockResolvedValue({
      user: { id: 'u', email: 'admin@example.com', name: 'Admin', roles: ['admin'] },
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    } as Awaited<ReturnType<typeof getSession>>);
    mockCreateErrorEventReader.mockReturnValue({
      list: mockList,
    } as unknown as ReturnType<typeof createErrorEventReader>);
  });

  it('読めない記録が無ければ警告を出さない', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage();

    expect(within(screen.getByRole('table')).getByText('正常な記録')).toBeInTheDocument();
    expect(screen.queryByText(/読めない記録が/)).not.toBeInTheDocument();
  });

  it('狭い画面向けの縦積みの一覧では、行全体が詳細へのリンクになる', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage();

    const list = screen.getByRole('list', { name: 'エラー履歴' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    const link = within(items[0]).getByRole('link');
    expect(link).toHaveAttribute(
      'href',
      `/errors/evt-1?at=${sampleEvent.occurredAt}&serviceId=stock-tracker&back=%2Ferrors%3Fperiod%3D24h`
    );
    expect(link).toHaveTextContent('正常な記録');
    expect(link).toHaveTextContent('メッセージ');
    expect(link).toHaveTextContent('error');
    expect(link).toHaveTextContent('stock-tracker');
    expect(link).toHaveTextContent('2026/05/06 09:00:00');
  });

  it('読めない記録があれば、件数と記録ごとの内訳を警告として一覧の上に出す', async () => {
    mockList.mockResolvedValue({
      items: [sampleEvent],
      unreadable: [
        {
          serviceId: 'admin',
          occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
          eventId: 'evt-bad',
          reason: 'Severity が不正です',
        },
        { reason: 'キーが読めません' },
      ],
      nextCursor: null,
    });

    await renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent(
      '読めない記録が 2 件あります。一覧には出していません。'
    );
    expect(
      screen.getByText(
        'サービス: admin / 発生時刻: 2026/05/06 09:00:00 / ID: evt-bad / 理由: Severity が不正です'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('サービス: 不明 / 発生時刻: 不明 / ID: 不明 / 理由: キーが読めません')
    ).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('正常な記録')).toBeInTheDocument();
    // 読めない記録に詳細リンクは付けない
    expect(screen.getAllByRole('link', { name: '詳細' })).toHaveLength(1);
    expect(
      within(screen.getByRole('list', { name: 'エラー履歴' })).getAllByRole('listitem')
    ).toHaveLength(1);
  });

  it('読めた記録が 0 件で読めない記録だけのときは、警告と「エラー履歴がありません」の両方を出す', async () => {
    mockList.mockResolvedValue({
      items: [],
      unreadable: [{ reason: '不正' }],
      nextCursor: null,
    });

    await renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent('読めない記録が 1 件あります');
    expect(screen.getByText('エラー履歴がありません')).toBeInTheDocument();
  });

  it('表と縦積みの一覧の両方で、タイトルと概要は 80 文字までで切り、超えると … を付ける', async () => {
    mockList.mockResolvedValue({
      items: [{ ...sampleEvent, title: 'あ'.repeat(270), message: 'い'.repeat(81) }],
      unreadable: [],
      nextCursor: null,
    });

    await renderPage();

    const table = screen.getByRole('table');
    const list = screen.getByRole('list', { name: 'エラー履歴' });
    for (const container of [table, list]) {
      expect(within(container).getByText(`${'あ'.repeat(80)}…`)).toBeInTheDocument();
      expect(within(container).getByText(`${'い'.repeat(80)}…`)).toBeInTheDocument();
    }
  });

  it('80 文字ちょうどのタイトルは切らない', async () => {
    mockList.mockResolvedValue({
      items: [{ ...sampleEvent, title: 'う'.repeat(80) }],
      unreadable: [],
      nextCursor: null,
    });

    await renderPage();

    expect(screen.getAllByText('う'.repeat(80))).toHaveLength(2);
  });

  it('詳細のリンクに、今の絞り込みと位置を back として持たせる', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage({ serviceId: 'stock-tracker', period: '7d', cursor: 'abc' });

    const href = screen.getByRole('link', { name: '詳細' }).getAttribute('href') ?? '';
    const params = new URL(href, 'http://localhost').searchParams;
    expect(params.get('back')).toBe('/errors?serviceId=stock-tracker&period=7d&cursor=abc');
    expect(params.get('serviceId')).toBe('stock-tracker');
  });

  it('back は serviceId を指定時のみ、period を解決後の値で持つ', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage({ period: 'invalid' });

    const href = screen.getByRole('link', { name: '詳細' }).getAttribute('href') ?? '';
    expect(new URL(href, 'http://localhost').searchParams.get('back')).toBe('/errors?period=24h');
  });

  it('cursor が読めないときは警告を出し、cursor を外した 1 ページ目を表示する', async () => {
    mockList
      .mockRejectedValueOnce(new InvalidInputError('cursor が不正な形式です'))
      .mockResolvedValueOnce({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage({ serviceId: 'stock-tracker', cursor: 'bad' });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'ページの位置が読めないため、最初のページを表示しています'
    );
    expect(screen.getAllByText('正常な記録').length).toBeGreaterThan(0);
    expect(mockList).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ cursor: expect.anything() })
    );
    // 読めなかった cursor は詳細からの戻り先に引き継がない
    const href = screen.getByRole('link', { name: '詳細' }).getAttribute('href') ?? '';
    expect(new URL(href, 'http://localhost').searchParams.get('back')).toBe(
      '/errors?serviceId=stock-tracker&period=24h'
    );
  });

  it('cursor が読めれば警告を出さない', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: null });

    await renderPage({ cursor: 'ok' });

    expect(screen.queryByText(/ページの位置が読めない/)).not.toBeInTheDocument();
  });

  it('InvalidInputError 以外の例外は投げる', async () => {
    mockList.mockRejectedValue(new Error('接続できません'));

    await expect(renderPage({ cursor: 'abc' })).rejects.toThrow('接続できません');
  });

  it('errors:read が無ければ権限不足の表示とダッシュボードへ戻るボタンを出す', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'u', email: 'a@example.com', name: 'A', roles: [] },
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    } as Awaited<ReturnType<typeof getSession>>);

    await renderPage();

    expect(screen.getByRole('link', { name: '← ダッシュボードへ戻る' })).toHaveAttribute(
      'href',
      '/dashboard'
    );
    expect(mockList).not.toHaveBeenCalled();
  });

  it('サービス ID の前後の空白を除いて絞り込み、入力欄と次のページにも除いた値を引き継ぐ', async () => {
    mockList.mockResolvedValue({ items: [sampleEvent], unreadable: [], nextCursor: 'next' });

    const element = await ErrorsListPage({
      searchParams: Promise.resolve({ serviceId: '  auth ', period: 'all' }),
    });
    render(element as React.ReactElement);

    expect(mockList).toHaveBeenCalledWith({ serviceId: 'auth' });
    expect(screen.getByLabelText('サービス ID')).toHaveValue('auth');
    expect(screen.getByRole('link', { name: /次のページ/ })).toHaveAttribute(
      'href',
      '/errors?serviceId=auth&period=all&cursor=next'
    );
  });

  it('サービス ID が空白だけなら絞り込まない', async () => {
    mockList.mockResolvedValue({ items: [], unreadable: [], nextCursor: null });

    const element = await ErrorsListPage({
      searchParams: Promise.resolve({ serviceId: '   ', period: 'all' }),
    });
    render(element as React.ReactElement);

    expect(mockList).toHaveBeenCalledWith({});
  });
});
