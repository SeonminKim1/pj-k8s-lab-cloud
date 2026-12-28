import { describe, expect, it } from 'vitest';
import {
  createdAtViewOf,
  formatKoreaDate,
  formatKoreaDateTime,
} from './dateFormat';

// 테스트는 TZ=UTC로 돈다(vite.config.ts). 입력은 UTC ISO로 적고 한국 시간 결과를 단언한다.
describe('formatKoreaDateTime', () => {
  it('한 자리 월·일·시·분을 0으로 채운다', () => {
    // UTC 1/1 18:04 = 한국 1/2 03:04
    expect(formatKoreaDateTime(new Date('2026-01-01T18:04:59Z'))).toBe(
      '2026-01-02 03:04',
    );
  });

  it('한국 자정 직전과 자정(UTC 14:59 / 15:00)', () => {
    expect(formatKoreaDateTime(new Date('2026-12-31T14:59:00Z'))).toBe(
      '2026-12-31 23:59',
    );
    expect(formatKoreaDateTime(new Date('2026-12-31T15:00:00Z'))).toBe(
      '2027-01-01 00:00',
    );
  });
});

describe('formatKoreaDate', () => {
  it('UTC로는 전날이어도 한국 날짜', () => {
    expect(formatKoreaDate(new Date('2025-11-02T15:00:00Z'))).toBe(
      '2025-11-03',
    );
  });
});

describe('createdAtViewOf', () => {
  it('보이는 한국 시각과 ISO를 묶는다(052)', () => {
    // 한국 12/24 10:31
    const date = new Date('2026-12-24T01:31:05Z');
    expect(createdAtViewOf(date)).toEqual({
      text: '2026-12-24 10:31',
      iso: date.toISOString(),
    });
  });
});
