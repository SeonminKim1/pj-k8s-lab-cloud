import { describe, expect, it } from 'vitest';
import { formatLocalDateTime } from './dateFormat';

describe('formatLocalDateTime', () => {
  it('한 자리 월·일·시·분을 0으로 채운다', () => {
    // 로컬 시간으로 만들어 실행 환경 시간대와 상관없이 같은 결과를 본다.
    expect(formatLocalDateTime(new Date(2026, 0, 2, 3, 4, 59))).toBe(
      '2026-01-02 03:04',
    );
  });

  it('두 자리 값과 자정 직전', () => {
    expect(formatLocalDateTime(new Date(2026, 11, 31, 23, 59))).toBe(
      '2026-12-31 23:59',
    );
  });
});
