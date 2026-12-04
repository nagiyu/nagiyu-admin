import { buildUnreadableMessage, formatUnreadableDetail } from '@/lib/errors/unreadable';

describe('buildUnreadableMessage', () => {
  it('件数を含む警告文を返す', () => {
    expect(buildUnreadableMessage(3)).toBe('読めない記録が 3 件あります。一覧には出していません。');
  });
});

describe('formatUnreadableDetail', () => {
  it('サービス / 発生時刻 (JST、秒まで) / ID / 理由を並べる', () => {
    const detail = formatUnreadableDetail({
      serviceId: 'admin',
      occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
      eventId: 'evt-1',
      reason: '不正な値',
    });

    expect(detail).toBe(
      'サービス: admin / 発生時刻: 2026/05/06 09:00:00 / ID: evt-1 / 理由: 不正な値'
    );
  });

  it('キーから取れなかった項目は「不明」にする', () => {
    expect(formatUnreadableDetail({ reason: '不正' })).toBe(
      'サービス: 不明 / 発生時刻: 不明 / ID: 不明 / 理由: 不正'
    );
  });
});
