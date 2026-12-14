/**
 * ErrorEventReader 共通ヘルパーの単体テスト
 */

import { InvalidInputError } from '@nagiyu/common';
import {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  assertCursorMatchesQuery,
  assertValidRange,
  parseOffsetCursor,
  decodeCursor,
  encodeCursor,
  normalizeLimit,
} from '../../../src/errors/reader.js';

describe('encodeCursor / decodeCursor', () => {
  it('オブジェクトを base64url 経由で往復できる', () => {
    const key = { PK: 'ERROR_EVENT#stock-tracker', SK: 'OCCURRED#2026-05-06T00:00:00Z#evt-1' };
    const cursor = encodeCursor(key);
    expect(typeof cursor).toBe('string');
    expect(decodeCursor(cursor)).toEqual(key);
  });

  it('decodeCursor は不正な文字列で例外を投げる', () => {
    expect(() => decodeCursor('not-base64!@#')).toThrow(InvalidInputError);
    expect(() => decodeCursor('not-base64!@#')).toThrow('cursor が不正な形式です');
  });

  it('decodeCursor は JSON でない base64 で例外を投げる', () => {
    const invalid = Buffer.from('not json', 'utf-8').toString('base64url');
    expect(() => decodeCursor(invalid)).toThrow(InvalidInputError);
    expect(() => decodeCursor(invalid)).toThrow('cursor が不正な形式です');
  });
});

describe('assertValidRange', () => {
  it('from が to より後なら InvalidInputError を投げる', () => {
    const range = { from: '2026-05-31T00:00:00Z', to: '2026-05-01T00:00:00Z' };
    expect(() => assertValidRange(range)).toThrow(InvalidInputError);
    expect(() => assertValidRange(range)).toThrow('from は to よりも前の時刻である必要があります');
  });

  it('from と to が同時刻、または片方のみの指定なら例外を投げない', () => {
    expect(() =>
      assertValidRange({ from: '2026-05-01T00:00:00Z', to: '2026-05-01T00:00:00Z' })
    ).not.toThrow();
    expect(() => assertValidRange({ from: '2026-05-01T00:00:00Z' })).not.toThrow();
    expect(() => assertValidRange({})).not.toThrow();
  });
});

describe('normalizeLimit', () => {
  it('未指定のとき既定値を返す', () => {
    expect(normalizeLimit(undefined)).toBe(DEFAULT_LIST_LIMIT);
  });

  it('正常値はそのまま整数にして返す', () => {
    expect(normalizeLimit(20)).toBe(20);
    expect(normalizeLimit(20.7)).toBe(20);
  });

  it('1 未満は 1 に丸める', () => {
    expect(normalizeLimit(0)).toBe(1);
    expect(normalizeLimit(-5)).toBe(1);
  });

  it('上限を超えると上限に丸める', () => {
    expect(normalizeLimit(MAX_LIST_LIMIT + 50)).toBe(MAX_LIST_LIMIT);
  });
});

describe('assertCursorMatchesQuery', () => {
  const sk = 'OCCURRED#2026-05-06T00:00:00.000Z#evt-1';
  const baseKey = { PK: 'ERROR_EVENT#stock-tracker', SK: sk };
  const gsiKey = { ...baseKey, GSI1PK: 'ERROR_EVENT_ALL', GSI1SK: sk };

  it('serviceId 指定時は PK と SK だけの正しいキーを通す', () => {
    expect(() => assertCursorMatchesQuery(baseKey, { serviceId: 'stock-tracker' })).not.toThrow();
  });

  it('serviceId 未指定時は GSI のキーを通す', () => {
    expect(() => assertCursorMatchesQuery(gsiKey, {})).not.toThrow();
  });

  it.each([
    ['空のオブジェクト', {}, 'stock-tracker'],
    ['知らないキー', { a: 1 }, 'stock-tracker'],
    ['キーが足りない', { PK: baseKey.PK }, 'stock-tracker'],
    ['キーが多い', { ...baseKey, GSI1PK: 'ERROR_EVENT_ALL' }, 'stock-tracker'],
    ['値が文字列でない', { ...baseKey, SK: 1 }, 'stock-tracker'],
    ['別サービスの PK', { ...baseKey, PK: 'ERROR_EVENT#other' }, 'stock-tracker'],
    ['SK の接頭辞が違う', { ...baseKey, SK: 'X#1' }, 'stock-tracker'],
    ['横断なのに GSI のキーが無い', baseKey, undefined],
    ['GSI1PK が違う', { ...gsiKey, GSI1PK: 'OTHER' }, undefined],
    ['PK の接頭辞が違う', { ...gsiKey, PK: 'OTHER#x' }, undefined],
    ['GSI1SK が SK と違う', { ...gsiKey, GSI1SK: `${sk}x` }, undefined],
    ['GSI1SK の値が文字列でない', { ...gsiKey, GSI1SK: 1 }, undefined],
  ])('%s は例外', (_name, key, serviceId) => {
    expect(() => assertCursorMatchesQuery(key, { serviceId })).toThrow(InvalidInputError);
    expect(() => assertCursorMatchesQuery(key, { serviceId })).toThrow('cursor が不正な形式です');
  });

  it('範囲の外の並びキーは例外、範囲の中と境界は通す', () => {
    const range = { serviceId: 'stock-tracker' };
    expect(() =>
      assertCursorMatchesQuery(baseKey, { ...range, fromKey: 'OCCURRED#2026-05-07T00:00:00.000Z' })
    ).toThrow(InvalidInputError);
    expect(() =>
      assertCursorMatchesQuery(baseKey, { ...range, toKey: 'OCCURRED#2026-05-05T00:00:00.000Z' })
    ).toThrow(InvalidInputError);
    expect(() =>
      assertCursorMatchesQuery(baseKey, { ...range, fromKey: sk, toKey: sk })
    ).not.toThrow();
  });
});

describe('parseOffsetCursor', () => {
  it('数字だけの文字列を件数にする', () => {
    expect(parseOffsetCursor('0')).toBe(0);
    expect(parseOffsetCursor('12')).toBe(12);
  });

  it('数字だけでなければ例外', () => {
    expect(() => parseOffsetCursor('abc')).toThrow(InvalidInputError);
    expect(() => parseOffsetCursor('-1')).toThrow('cursor が不正な形式です');
  });
});
