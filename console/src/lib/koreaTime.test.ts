import { describe, expect, it } from 'vitest';
import { KOREA_TIME_ZONE, koreaParts } from './koreaTime';

// 테스트는 TZ=UTC로 돈다(vite.config.ts). 브라우저 시간대와 상관없이 한국 시간이 나오는지 본다.
describe('koreaParts', () => {
  it('시간대 이름은 Asia/Seoul이다', () => {
    expect(KOREA_TIME_ZONE).toBe('Asia/Seoul');
  });

  it('실행 시간대가 UTC다(이 파일의 단언이 우연히 통과하지 않게)', () => {
    expect(new Date('2026-12-01T00:00:00Z').getHours()).toBe(0);
  });

  it('UTC 14:59는 같은 날 23:59', () => {
    expect(koreaParts(new Date('2026-12-01T14:59:00Z'))).toEqual({
      year: 2026,
      month: 12,
      day: 1,
      hour: 23,
      minute: 59,
    });
  });

  it('UTC 15:00은 다음 날 00:00(시는 24가 아니라 0)', () => {
    expect(koreaParts(new Date('2026-12-01T15:00:00Z'))).toEqual({
      year: 2026,
      month: 12,
      day: 2,
      hour: 0,
      minute: 0,
    });
  });

  it('월말·연말에 다음 달·해로 넘어간다', () => {
    expect(koreaParts(new Date('2027-02-28T15:30:00Z'))).toMatchObject({
      year: 2027,
      month: 3,
      day: 1,
    });
    expect(koreaParts(new Date('2026-12-31T15:00:00Z'))).toMatchObject({
      year: 2027,
      month: 1,
      day: 1,
    });
  });
});
