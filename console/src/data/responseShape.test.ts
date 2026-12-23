import { describe, expect, it } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import {
  asArray,
  asRecord,
  requireCount,
  requireNullableString,
  requireString,
} from './responseShape';

function expectUnknown(run: () => unknown): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: ErrorCode.UNKNOWN_ERROR.code });
    return;
  }
  throw new Error('예외가 나야 한다');
}

describe('responseShape', () => {
  it('asRecord는 배열이 아닌 객체만 받는다', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expectUnknown(() => asRecord([]));
    expectUnknown(() => asRecord(null));
    expectUnknown(() => asRecord('x'));
  });

  it('asArray는 배열만 받는다', () => {
    expect(asArray([1])).toEqual([1]);
    expectUnknown(() => asArray({}));
  });

  it('requireString·requireNullableString', () => {
    expect(requireString('a')).toBe('a');
    expectUnknown(() => requireString(1));
    expect(requireNullableString(null)).toBeNull();
    expectUnknown(() => requireNullableString(undefined));
  });

  it('requireCount는 0 이상의 안전한 정수만 받는다', () => {
    expect(requireCount(0)).toBe(0);
    expect(requireCount(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    for (const bad of [-1, 1.5, 2 ** 53, Number.NaN, '1', undefined]) {
      expectUnknown(() => requireCount(bad));
    }
  });
});
