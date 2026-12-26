import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * 화면의 시각·날짜·달은 한국 시간 하나이고, 화면 글자에 UTC를 말하지 않는다(048 SPEC "바뀌는 표시").
 * 주석까지 포함해 `src/` 아래 테스트가 아닌 `.ts`·`.tsx`에 "UTC"가 없는지 본다. 주석도 "UTC 달"로 남아 있으면
 * 다음 사람이 그 기준을 따라 쓸 수 있어 함께 막는다. 기계용 ISO(`toISOString`)는 글자 "UTC"가 없어 걸리지 않는다.
 * 표준 API(`Date.UTC(...)`, `getUTCFullYear()`, `toUTCString()`)는 화면 글자가 아니라 계산이므로 허용한다:
 * 낱말 "UTC"만 잡고(`getUTC…`처럼 식별자 안이면 낱말이 아니다), `Date.UTC`는 뺀다.
 */
export const UTC_MENTION = /(?<!Date\.)\bUTC\b/;
const SRC_DIR = join(import.meta.dirname, '..', 'src');

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(path);
    return /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) ? [path] : [];
  });
}

describe('UTC 언급 없음', () => {
  it('검사할 파일이 있다(경로가 틀려 빈 목록으로 통과하지 않게)', () => {
    expect(listSourceFiles(SRC_DIR).length).toBeGreaterThan(50);
  });

  it('낱말 "UTC"는 잡고 표준 API 이름은 허용한다', () => {
    for (const text of ['한 달(UTC)', '// UTC 달', "'UTC'", 'UTC 기준']) {
      expect(UTC_MENTION.test(text)).toBe(true);
    }
    for (const text of [
      'Date.UTC(2026, 0, 1)',
      'date.getUTCFullYear()',
      'date.setUTCHours(0)',
      'date.toUTCString()',
    ]) {
      expect(UTC_MENTION.test(text)).toBe(false);
    }
  });

  it('src의 코드·주석에 "UTC"가 없다', () => {
    const found = listSourceFiles(SRC_DIR)
      .filter((file) => UTC_MENTION.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_DIR, file));
    expect(found).toEqual([]);
  });
});
