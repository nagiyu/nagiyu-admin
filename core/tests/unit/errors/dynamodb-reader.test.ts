/**
 * DynamoDBErrorEventReader の単体テスト
 */

import { GetCommand, QueryCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { InvalidInputError, logger, type ErrorEvent } from '@nagiyu/common';
import { ErrorEventMapper, ERROR_EVENT_GSI1_PK } from '@nagiyu/aws';
import { DynamoDBErrorEventReader } from '../../../src/errors/dynamodb-reader.js';
import { encodeCursor } from '../../../src/errors/reader.js';

const sampleEvent: ErrorEvent = {
  eventId: 'evt-1',
  serviceId: 'stock-tracker',
  source: 'cloudwatch-alarm',
  severity: 'error',
  title: 'sample',
  message: 'sample',
  context: '{}',
  occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
};

const mapper = new ErrorEventMapper();

const itemFor = (event: ErrorEvent): Record<string, unknown> => mapper.toItem(event);

describe('DynamoDBErrorEventReader', () => {
  let mockDocClient: jest.Mocked<DynamoDBDocumentClient>;
  let reader: DynamoDBErrorEventReader;

  beforeEach(() => {
    mockDocClient = { send: jest.fn() } as unknown as jest.Mocked<DynamoDBDocumentClient>;
    reader = new DynamoDBErrorEventReader(mockDocClient, 'test-error-events');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('list', () => {
    it('serviceId 未指定なら GSI1 にクエリし、全件横断する', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [itemFor(sampleEvent)] } as never);

      const result = await reader.list({});

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.IndexName).toBe('AllByOccurredAt');
      expect(cmd.input.ExpressionAttributeValues?.[':pk']).toBe(ERROR_EVENT_GSI1_PK);
      expect(cmd.input.ScanIndexForward).toBe(false);
      expect(result.items).toEqual([sampleEvent]);
      expect(result.nextCursor).toBeNull();
    });

    it('serviceId 指定なら main table の PK にクエリする', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);

      await reader.list({ serviceId: 'stock-tracker' });

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.IndexName).toBeUndefined();
      expect(cmd.input.ExpressionAttributeValues?.[':pk']).toBe('ERROR_EVENT#stock-tracker');
    });

    it('from / to 両方ある場合は SK BETWEEN になる', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);

      await reader.list({
        serviceId: 'stock-tracker',
        from: '2026-05-01T00:00:00Z',
        to: '2026-05-31T23:59:59Z',
      });

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.KeyConditionExpression).toContain('BETWEEN');
    });

    it('from のみなら >= で絞る', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);
      await reader.list({ from: '2026-05-01T00:00:00Z' });
      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.KeyConditionExpression).toContain('>=');
    });

    it('to のみなら <= で絞る', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);
      await reader.list({ to: '2026-05-31T00:00:00Z' });
      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.KeyConditionExpression).toContain('<=');
    });

    it('from / to は SK に埋め込まれる固定長の ISO 文字列に揃えて比較する', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);

      await reader.list({ from: '2026-05-01T00:00:00Z', to: '2026-05-31T23:59:59Z' });

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.ExpressionAttributeValues?.[':from']).toBe(
        'OCCURRED#2026-05-01T00:00:00.000Z'
      );
      expect(cmd.input.ExpressionAttributeValues?.[':to']).toBe(
        'OCCURRED#2026-05-31T23:59:59.000Z\uffff'
      );
    });

    it('解釈できない from はそのまま比較に使う', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);

      await reader.list({ from: 'x' });

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.ExpressionAttributeValues?.[':from']).toBe('OCCURRED#x');
    });

    it('旧形式の Item も読める', async () => {
      mockDocClient.send.mockResolvedValueOnce({
        Items: [
          {
            PK: 'ERROR_EVENT#stock-tracker',
            SK: 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1',
            eventId: 'evt-1',
            serviceId: 'stock-tracker',
            source: 'cloudwatch-alarm',
            severity: 'error',
            title: 'sample',
            message: 'sample',
            context: '{}',
            occurredAt: '2026-05-06T00:00:00.000Z',
            ttl: 1,
          },
        ],
      } as never);

      const result = await reader.list({});
      expect(result.items).toEqual([sampleEvent]);
    });

    describe('読めない記録', () => {
      const badItem = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
        ...itemFor({ ...sampleEvent, eventId: 'evt-bad', serviceId: 'admin' }),
        ...overrides,
      });

      let errorSpy: jest.SpyInstance;

      beforeEach(() => {
        errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
      });

      afterEach(() => {
        errorSpy.mockRestore();
      });

      it('一覧外の Severity の記録は unreadable に分け、読めた記録だけ items に入れる', async () => {
        mockDocClient.send.mockResolvedValueOnce({
          Items: [badItem({ Severity: 'fatal' }), itemFor(sampleEvent)],
        } as never);

        const result = await reader.list({});

        expect(result.items).toEqual([sampleEvent]);
        expect(result.unreadable).toHaveLength(1);
        expect(result.unreadable[0]).toMatchObject({
          serviceId: 'admin',
          occurredAt: Date.parse('2026-05-06T00:00:00.000Z'),
          eventId: 'evt-bad',
        });
        expect(result.unreadable[0].reason).toContain('Severity');
      });

      it('項目が欠けた記録も unreadable に分ける', async () => {
        const item = badItem();
        delete item.Title;
        mockDocClient.send.mockResolvedValueOnce({ Items: [item] } as never);

        const result = await reader.list({});

        expect(result.items).toEqual([]);
        expect(result.unreadable).toHaveLength(1);
      });

      it('キーが読めない Item は、取れない項目を省いて unreadable に入れる', async () => {
        const item = badItem({ PK: 'OTHER#x', SK: 'unknown', Severity: 'fatal' });
        mockDocClient.send.mockResolvedValueOnce({ Items: [item] } as never);

        const result = await reader.list({});

        expect(result.unreadable).toEqual([{ reason: expect.any(String) }]);
      });

      it('SK の時刻が解釈できなければ occurredAt を省く', async () => {
        const item = badItem({ SK: 'OCCURRED#not-a-date#evt-x', Severity: 'fatal' });
        mockDocClient.send.mockResolvedValueOnce({ Items: [item] } as never);

        const result = await reader.list({});

        expect(result.unreadable[0]).toMatchObject({ serviceId: 'admin', eventId: 'evt-x' });
        expect(result.unreadable[0]).not.toHaveProperty('occurredAt');
      });

      it('SK に eventId の区切りが無ければ occurredAt と eventId を省く', async () => {
        const item = badItem({ SK: 'OCCURRED#2026-05-06T00:00:00.000Z', Severity: 'fatal' });
        mockDocClient.send.mockResolvedValueOnce({ Items: [item] } as never);

        const result = await reader.list({});

        expect(result.unreadable[0]).not.toHaveProperty('occurredAt');
        expect(result.unreadable[0]).not.toHaveProperty('eventId');
      });

      it('読めない記録があれば件数と内訳をエラーログに出す', async () => {
        mockDocClient.send.mockResolvedValueOnce({
          Items: [badItem({ Severity: 'fatal' })],
        } as never);

        await reader.list({});

        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(errorSpy).toHaveBeenCalledWith(
          '読めないエラー履歴を除外して一覧を返します',
          expect.objectContaining({
            unreadableCount: 1,
            unreadable: [expect.objectContaining({ eventId: 'evt-bad' })],
          })
        );
      });

      it('ログの内訳は先頭 10 件までで、件数は全件を出す', async () => {
        const items = Array.from({ length: 12 }, (_, i) =>
          badItem({ Severity: 'fatal', SK: `OCCURRED#2026-05-06T00:00:00.000Z#e${i}` })
        );
        mockDocClient.send.mockResolvedValueOnce({ Items: items } as never);

        const result = await reader.list({});

        expect(result.unreadable).toHaveLength(12);
        const context = errorSpy.mock.calls[0][1] as { unreadableCount: number; unreadable: [] };
        expect(context.unreadableCount).toBe(12);
        expect(context.unreadable).toHaveLength(10);
      });

      it('読めない記録が無ければログを出さない', async () => {
        mockDocClient.send.mockResolvedValueOnce({ Items: [itemFor(sampleEvent)] } as never);

        const result = await reader.list({});

        expect(result.unreadable).toEqual([]);
        expect(errorSpy).not.toHaveBeenCalled();
      });

      it('InvalidEntityDataError 以外の例外は握りつぶさず投げる', async () => {
        jest.spyOn(ErrorEventMapper.prototype, 'toEntity').mockImplementationOnce(() => {
          throw new TypeError('想定外');
        });
        mockDocClient.send.mockResolvedValueOnce({ Items: [itemFor(sampleEvent)] } as never);

        await expect(reader.list({})).rejects.toThrow('想定外');
      });
    });

    it('from > to のとき例外', async () => {
      await expect(
        reader.list({ from: '2026-05-31T00:00:00Z', to: '2026-05-01T00:00:00Z' })
      ).rejects.toThrow('from は to よりも前の時刻');
      expect(mockDocClient.send).not.toHaveBeenCalled();
    });

    it('LastEvaluatedKey がある場合 nextCursor を返す', async () => {
      mockDocClient.send.mockResolvedValueOnce({
        Items: [itemFor(sampleEvent)],
        LastEvaluatedKey: { PK: 'ERROR_EVENT#stock-tracker', SK: 'OCCURRED#x#y' },
      } as never);

      const result = await reader.list({});
      expect(result.nextCursor).not.toBeNull();
    });

    it('cursor が指定されていれば ExclusiveStartKey に渡す', async () => {
      const lastKey = { PK: 'ERROR_EVENT#stock-tracker', SK: 'OCCURRED#x#y' };
      const cursor = encodeCursor(lastKey);
      mockDocClient.send.mockResolvedValueOnce({ Items: [] } as never);

      await reader.list({ serviceId: 'stock-tracker', cursor });

      const cmd = mockDocClient.send.mock.calls[0][0] as QueryCommand;
      expect(cmd.input.ExclusiveStartKey).toEqual(lastKey);
    });

    it('問い合わせのキーと合わない cursor は問い合わせずに InvalidInputError', async () => {
      await expect(reader.list({ cursor: encodeCursor({}) })).rejects.toThrow(InvalidInputError);
      await expect(
        reader.list({
          serviceId: 'stock-tracker',
          cursor: encodeCursor({ PK: 'ERROR_EVENT#other', SK: 'OCCURRED#x#y' }),
        })
      ).rejects.toThrow('cursor が不正な形式です');
      expect(mockDocClient.send).not.toHaveBeenCalled();
    });

    it('from / to の範囲の外を指す cursor は InvalidInputError', async () => {
      const cursor = encodeCursor({
        PK: 'ERROR_EVENT#stock-tracker',
        SK: 'OCCURRED#2026-04-01T00:00:00.000Z#evt-1',
      });

      await expect(
        reader.list({ serviceId: 'stock-tracker', from: '2026-05-01T00:00:00Z', cursor })
      ).rejects.toThrow(InvalidInputError);
      expect(mockDocClient.send).not.toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('PK + SK で 1 件取得できる', async () => {
      mockDocClient.send.mockResolvedValueOnce({ Item: itemFor(sampleEvent) } as never);

      const result = await reader.findById(
        sampleEvent.eventId,
        sampleEvent.occurredAt,
        sampleEvent.serviceId
      );

      const cmd = mockDocClient.send.mock.calls[0][0] as GetCommand;
      expect(cmd).toBeInstanceOf(GetCommand);
      expect(cmd.input.Key).toEqual({
        PK: 'ERROR_EVENT#stock-tracker',
        SK: 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1',
      });
      expect(result).toEqual(sampleEvent);
    });

    it('該当無しなら null', async () => {
      mockDocClient.send.mockResolvedValueOnce({} as never);
      const result = await reader.findById('x', sampleEvent.occurredAt, 'stock-tracker');
      expect(result).toBeNull();
    });

    it('不正な Item なら例外を伝える', async () => {
      mockDocClient.send.mockResolvedValueOnce({
        Item: { ...itemFor(sampleEvent), Source: 'unknown' },
      } as never);

      await expect(
        reader.findById(sampleEvent.eventId, sampleEvent.occurredAt, sampleEvent.serviceId)
      ).rejects.toThrow('Source');
    });
  });
});
