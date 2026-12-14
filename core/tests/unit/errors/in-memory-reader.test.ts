/**
 * InMemoryErrorEventReader の単体テスト
 */

import { InvalidInputError, logger, type ErrorEvent } from '@nagiyu/common';
import { ErrorEventMapper, InMemoryErrorEventWriter, InMemorySingleTableStore } from '@nagiyu/aws';
import { InMemoryErrorEventReader } from '../../../src/errors/in-memory-reader.js';

const sampleEvent = (overrides: Partial<ErrorEvent> = {}): ErrorEvent => ({
  eventId: 'evt-1',
  serviceId: 'stock-tracker',
  source: 'cloudwatch-alarm',
  severity: 'error',
  title: 'sample',
  message: 'sample message',
  context: '{}',
  occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
  ...overrides,
});

describe('InMemoryErrorEventReader', () => {
  let reader: InMemoryErrorEventReader;
  let writer: InMemoryErrorEventWriter;
  let store: InMemorySingleTableStore;

  // 実際の書き込み経路 (Writer) と同じ形の Item を読むため、Writer で書く
  const put = (event: ErrorEvent): Promise<void> => writer.put(event);

  beforeEach(() => {
    store = new InMemorySingleTableStore();
    reader = new InMemoryErrorEventReader(store);
    writer = new InMemoryErrorEventWriter(store);
  });

  it('list は put した順とは無関係に occurredAt 降順で返す', async () => {
    await put(sampleEvent({ eventId: 'a', occurredAt: Date.parse('2026-05-06T00:00:00.000Z') }));
    await put(sampleEvent({ eventId: 'b', occurredAt: Date.parse('2026-05-06T01:00:00.000Z') }));
    await put(sampleEvent({ eventId: 'c', occurredAt: Date.parse('2026-05-05T23:00:00.000Z') }));

    const result = await reader.list({});
    expect(result.items.map((e) => e.eventId)).toEqual(['b', 'a', 'c']);
    expect(result.nextCursor).toBeNull();
  });

  it('serviceId で絞り込める', async () => {
    await put(sampleEvent({ eventId: 'a', serviceId: 'stock-tracker' }));
    await put(sampleEvent({ eventId: 'b', serviceId: 'admin' }));

    const result = await reader.list({ serviceId: 'stock-tracker' });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].eventId).toBe('a');
  });

  it('from / to で期間絞り込みできる', async () => {
    await put(sampleEvent({ eventId: 'a', occurredAt: Date.parse('2026-05-01T00:00:00.000Z') }));
    await put(sampleEvent({ eventId: 'b', occurredAt: Date.parse('2026-05-05T00:00:00.000Z') }));
    await put(sampleEvent({ eventId: 'c', occurredAt: Date.parse('2026-05-10T00:00:00.000Z') }));

    const result = await reader.list({
      from: '2026-05-04T00:00:00.000Z',
      to: '2026-05-09T00:00:00.000Z',
    });
    expect(result.items.map((e) => e.eventId)).toEqual(['b']);
  });

  it('limit + cursor でページングできる', async () => {
    for (let i = 0; i < 5; i++) {
      await put(
        sampleEvent({
          eventId: `evt-${i}`,
          occurredAt: Date.parse(`2026-05-0${i + 1}T00:00:00.000Z`),
        })
      );
    }

    const first = await reader.list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const second = await reader.list({ limit: 2, cursor: first.nextCursor! });
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).not.toBeNull();

    const third = await reader.list({ limit: 2, cursor: second.nextCursor! });
    expect(third.items).toHaveLength(1);
    expect(third.nextCursor).toBeNull();
  });

  it('ちょうど limit 件で終わるページにも cursor を付け、次のページは空になる (実 DynamoDB と同じ)', async () => {
    await put(sampleEvent({ eventId: 'a' }));
    await put(sampleEvent({ eventId: 'b', occurredAt: Date.parse('2026-05-07T00:00:00.000Z') }));

    const first = await reader.list({ limit: 2 });
    expect(first.nextCursor).not.toBeNull();

    const second = await reader.list({ limit: 2, cursor: first.nextCursor! });
    expect(second.items).toEqual([]);
    expect(second.nextCursor).toBeNull();
  });

  it.each(['abc', '-1', '1.5', ' 1'])('数字だけでない cursor (%j) は例外', async (cursor) => {
    await put(sampleEvent());

    await expect(reader.list({ cursor: cursor })).rejects.toThrow(InvalidInputError);
    await expect(reader.list({ cursor: cursor })).rejects.toThrow('cursor が不正な形式です');
  });

  it('同じ時刻の複数イベントは SK (eventId) の降順で返す', async () => {
    await put(sampleEvent({ eventId: 'a' }));
    await put(sampleEvent({ eventId: 'b' }));

    const result = await reader.list({});
    expect(result.items.map((e) => e.eventId)).toEqual(['b', 'a']);
  });

  it('旧形式 (小文字属性・ISO 文字列) の Item も list / findById で読める', async () => {
    const store = new InMemorySingleTableStore();
    const sharedReader = new InMemoryErrorEventReader(store);
    store.putByKey(
      { PK: 'ERROR_EVENT#stock-tracker', SK: 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1' },
      {
        PK: 'ERROR_EVENT#stock-tracker',
        SK: 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1',
        GSI1PK: 'ERROR_EVENT_ALL',
        GSI1SK: 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1',
        eventId: 'evt-1',
        serviceId: 'stock-tracker',
        source: 'cloudwatch-alarm',
        severity: 'error',
        title: 'sample',
        message: 'sample message',
        context: '{}',
        occurredAt: '2026-05-06T00:00:00.000Z',
        ttl: 1,
      }
    );

    expect((await sharedReader.list({})).items).toEqual([sampleEvent()]);
    expect(
      await sharedReader.findById('evt-1', Date.parse('2026-05-06T00:00:00.000Z'), 'stock-tracker')
    ).toEqual(sampleEvent());
  });

  it('findById は eventId / occurredAt / serviceId 全一致で返す', async () => {
    const event = sampleEvent({ eventId: 'evt-1', serviceId: 's1' });
    await put(event);

    const found = await reader.findById('evt-1', event.occurredAt, 's1');
    expect(found).toEqual(event);
  });

  it('findById は不一致のとき null', async () => {
    await put(sampleEvent({ eventId: 'evt-1' }));
    expect(
      await reader.findById('missing', Date.parse('2026-01-01T00:00:00.000Z'), 'stock-tracker')
    ).toBeNull();
  });

  it('reset で状態をクリア', async () => {
    await put(sampleEvent());
    reader.reset();
    const result = await reader.list({});
    expect(result.items).toEqual([]);
  });

  describe('読めない記録', () => {
    let errorSpy: jest.SpyInstance;

    // 書き込み経路で作った Item の一部を壊して、保存データの不正を再現する
    const putBroken = (
      event: ErrorEvent,
      broken: Record<string, unknown> = { Severity: 'fatal' }
    ): void => {
      const item = { ...new ErrorEventMapper().toItem(event), ...broken };
      store.putByKey({ PK: String(item.PK), SK: String(item.SK) }, item);
    };

    beforeEach(() => {
      errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      errorSpy.mockRestore();
    });

    it('読めた記録は items、読めない記録は unreadable に分ける', async () => {
      await put(sampleEvent({ eventId: 'ok' }));
      putBroken(sampleEvent({ eventId: 'bad', serviceId: 'admin' }));

      const result = await reader.list({});

      expect(result.items.map((e) => e.eventId)).toEqual(['ok']);
      expect(result.unreadable).toEqual([
        {
          serviceId: 'admin',
          occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
          eventId: 'bad',
          reason: expect.stringContaining('Severity'),
        },
      ]);
    });

    it('項目が欠けた記録も unreadable に分ける', async () => {
      putBroken(sampleEvent({ eventId: 'bad' }), { Title: undefined });

      const result = await reader.list({});

      expect(result.items).toEqual([]);
      expect(result.unreadable).toHaveLength(1);
    });

    it('SK の時刻で期間を絞り込む', async () => {
      putBroken(
        sampleEvent({ eventId: 'old', occurredAt: Date.parse('2026-05-01T00:00:00.000Z') })
      );
      putBroken(
        sampleEvent({ eventId: 'new', occurredAt: Date.parse('2026-05-06T00:00:00.000Z') })
      );

      const result = await reader.list({ from: '2026-05-05T00:00:00.000Z' });

      expect(result.unreadable.map((u) => u.eventId)).toEqual(['new']);
    });

    it('serviceId で絞り込む', async () => {
      putBroken(sampleEvent({ eventId: 'a', serviceId: 'admin' }));
      putBroken(sampleEvent({ eventId: 'b', serviceId: 'other' }));

      const result = await reader.list({ serviceId: 'admin' });

      expect(result.unreadable.map((u) => u.eventId)).toEqual(['a']);
    });

    it('読めない記録もページの 1 件として数え、SK の降順に並べる', async () => {
      await put(sampleEvent({ eventId: 'a', occurredAt: Date.parse('2026-05-06T03:00:00.000Z') }));
      putBroken(sampleEvent({ eventId: 'b', occurredAt: Date.parse('2026-05-06T02:00:00.000Z') }));
      await put(sampleEvent({ eventId: 'c', occurredAt: Date.parse('2026-05-06T01:00:00.000Z') }));

      const first = await reader.list({ limit: 2 });
      expect(first.items.map((e) => e.eventId)).toEqual(['a']);
      expect(first.unreadable.map((u) => u.eventId)).toEqual(['b']);
      expect(first.nextCursor).toBe('2');

      const second = await reader.list({ limit: 2, cursor: first.nextCursor ?? undefined });
      expect(second.items.map((e) => e.eventId)).toEqual(['c']);
      expect(second.unreadable).toEqual([]);
    });

    it('時刻が取れない記録は、期間指定が無いときだけ含める', async () => {
      putBroken(sampleEvent({ eventId: 'bad' }), {
        Severity: 'fatal',
        SK: 'OCCURRED#not-a-date#bad',
      });

      const all = await reader.list({});
      const ranged = await reader.list({ from: '2026-05-01T00:00:00.000Z' });

      expect(all.unreadable).toHaveLength(1);
      expect(all.unreadable[0]).not.toHaveProperty('occurredAt');
      expect(ranged.unreadable).toEqual([]);
    });

    it('読めない記録があれば件数と内訳をエラーログに出す', async () => {
      putBroken(sampleEvent({ eventId: 'bad' }));

      await reader.list({});

      expect(errorSpy).toHaveBeenCalledWith(
        '読めないエラー履歴を除外して一覧を返します',
        expect.objectContaining({ unreadableCount: 1 })
      );
    });

    it('読めない記録が無ければログを出さない', async () => {
      await put(sampleEvent());

      await reader.list({});

      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('InvalidEntityDataError 以外の例外は握りつぶさず投げる', async () => {
      await put(sampleEvent());
      jest.spyOn(ErrorEventMapper.prototype, 'toEntity').mockImplementationOnce(() => {
        throw new TypeError('想定外');
      });

      await expect(reader.list({})).rejects.toThrow('想定外');
    });
  });
});
