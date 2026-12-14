/**
 * cursor が読めないときの一覧の読み直しの単体テスト
 */
import { InvalidInputError } from '@nagiyu/common';
import { listWithCursorFallback } from '@/lib/errors/list-with-cursor-fallback';

const emptyResult = { items: [], unreadable: [], nextCursor: null };

describe('listWithCursorFallback', () => {
  it('読めれば結果をそのまま返す', async () => {
    const list = jest.fn().mockResolvedValue(emptyResult);

    const outcome = await listWithCursorFallback({ list }, { cursor: 'abc' });

    expect(outcome).toEqual({ result: emptyResult, cursorIgnored: false });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('cursor で InvalidInputError なら cursor を外して読み直す', async () => {
    const list = jest
      .fn()
      .mockRejectedValueOnce(new InvalidInputError('cursor が不正な形式です'))
      .mockResolvedValueOnce(emptyResult);

    const outcome = await listWithCursorFallback({ list }, { serviceId: 's', cursor: 'bad' });

    expect(outcome).toEqual({ result: emptyResult, cursorIgnored: true });
    expect(list).toHaveBeenNthCalledWith(1, { serviceId: 's', cursor: 'bad' });
    expect(list).toHaveBeenNthCalledWith(2, { serviceId: 's' });
  });

  it('cursor が無いときの InvalidInputError は投げ直す', async () => {
    const error = new InvalidInputError('from は to よりも前の時刻である必要があります');
    const list = jest.fn().mockRejectedValue(error);

    await expect(listWithCursorFallback({ list }, {})).rejects.toBe(error);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('InvalidInputError 以外は cursor があっても投げ直す', async () => {
    const error = new Error('接続できません');
    const list = jest.fn().mockRejectedValue(error);

    await expect(listWithCursorFallback({ list }, { cursor: 'abc' })).rejects.toBe(error);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('読み直しの失敗は投げる', async () => {
    const error = new Error('接続できません');
    const list = jest
      .fn()
      .mockRejectedValueOnce(new InvalidInputError('cursor が不正な形式です'))
      .mockRejectedValueOnce(error);

    await expect(listWithCursorFallback({ list }, { cursor: 'bad' })).rejects.toBe(error);
  });
});
