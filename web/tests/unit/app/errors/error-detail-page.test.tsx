import { render, screen } from '@testing-library/react';
import ErrorDetailPage from '@/app/(protected)/errors/[eventId]/page';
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
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

const mockCreateErrorEventReader = createErrorEventReader as jest.MockedFunction<
  typeof createErrorEventReader
>;
const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;

const sampleEvent = {
  eventId: 'evt-1',
  serviceId: 'stock-tracker',
  source: 'cloudwatch-alarm',
  severity: 'critical',
  title: '詳細の記録',
  message: 'メッセージ',
  context: '{}',
  occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
};

describe('ErrorDetailPage', () => {
  const mockFindById = jest.fn();

  const renderPage = async (searchParams: Record<string, string>) => {
    const element = await ErrorDetailPage({
      params: Promise.resolve({ eventId: 'evt-1' }),
      searchParams: Promise.resolve(searchParams),
    });
    render(element as React.ReactElement);
  };

  const validParams = { at: String(sampleEvent.occurredAt), serviceId: 'stock-tracker' };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.USE_IN_MEMORY_DB = 'true';
    mockGetSession.mockResolvedValue({
      user: { id: 'u', email: 'admin@example.com', name: 'Admin', roles: ['admin'] },
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    } as Awaited<ReturnType<typeof getSession>>);
    mockFindById.mockResolvedValue(sampleEvent);
    mockCreateErrorEventReader.mockReturnValue({
      findById: mockFindById,
    } as unknown as ReturnType<typeof createErrorEventReader>);
  });

  it('back が一覧の URL なら、戻るリンクがそれになる', async () => {
    const back = '/errors?serviceId=stock-tracker&period=7d&cursor=abc';

    await renderPage({ ...validParams, back });

    expect(screen.getByRole('link', { name: '← エラー履歴に戻る' })).toHaveAttribute('href', back);
  });

  it.each([undefined, '/dashboard', '//evil.example.com'])(
    'back が %s なら、戻るリンクは /errors になる',
    async (back) => {
      await renderPage(back === undefined ? validParams : { ...validParams, back });

      expect(screen.getByRole('link', { name: '← エラー履歴に戻る' })).toHaveAttribute(
        'href',
        '/errors'
      );
    }
  );

  it('at が Date の範囲を超えるときは見つからない扱いにする', async () => {
    await expect(renderPage({ ...validParams, at: '99999999999999999999' })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(mockFindById).not.toHaveBeenCalled();
  });

  it('errors:read が無ければ権限不足の表示とダッシュボードへ戻るボタンを出す', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'u', email: 'a@example.com', name: 'A', roles: [] },
      expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    } as Awaited<ReturnType<typeof getSession>>);

    await renderPage(validParams);

    expect(screen.getByRole('link', { name: '← ダッシュボードへ戻る' })).toHaveAttribute(
      'href',
      '/dashboard'
    );
    expect(mockFindById).not.toHaveBeenCalled();
  });
});
