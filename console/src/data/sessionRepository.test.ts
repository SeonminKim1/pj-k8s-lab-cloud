import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSessionRepository,
  SESSION_STORAGE_KEY,
} from './sessionRepository';

const NOW = 1_800_000_000_000;
const session = { accessToken: 'tok', expiresAt: NOW + 1000 };

/** 쓰기를 실패하게 만들 수 있는 가짜 저장소. */
function fakeStorage(): Storage & {
  failWrites: boolean;
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    failWrites: false,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: () => null,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (this.failWrites)
        throw new DOMException('quota', 'QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

let storage: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  storage = fakeStorage();
});

describe('sessionRepository', () => {
  it('저장한 세션을 읽고 지운다', () => {
    const repo = createSessionRepository(() => storage);
    repo.save(session);
    expect(JSON.parse(storage.data.get(SESSION_STORAGE_KEY) ?? '')).toEqual(
      session,
    );
    expect(repo.read(NOW)).toEqual(session);
    repo.clear();
    expect(repo.read(NOW)).toBeNull();
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('만료됐으면 null을 돌려주고 키를 지운다', () => {
    const repo = createSessionRepository(() => storage);
    repo.save(session);
    expect(repo.read(session.expiresAt)).toBeNull();
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('깨진 값은 지운다', () => {
    storage.data.set(SESSION_STORAGE_KEY, '{');
    const repo = createSessionRepository(() => storage);
    expect(repo.read(NOW)).toBeNull();
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('정상 저장 때는 메모리에 두지 않는다(다른 탭의 로그아웃이 반영된다)', () => {
    const repo = createSessionRepository(() => storage);
    repo.save(session);
    storage.data.delete(SESSION_STORAGE_KEY); // 다른 탭이 로그아웃
    expect(repo.read(NOW)).toBeNull();
  });

  it('쓰기가 실패하면 메모리에 두고 읽는다', () => {
    storage.failWrites = true;
    const repo = createSessionRepository(() => storage);
    repo.save(session);
    expect(repo.read(NOW)).toEqual(session);
  });

  it('메모리 세션도 만료를 판정한다', () => {
    storage.failWrites = true;
    const repo = createSessionRepository(() => storage);
    repo.save(session);
    expect(repo.read(session.expiresAt)).toBeNull();
    expect(repo.read(NOW)).toBeNull();
  });

  it('clear는 메모리와 저장소를 모두 지운다', () => {
    storage.data.set(SESSION_STORAGE_KEY, JSON.stringify(session));
    storage.failWrites = true;
    const repo = createSessionRepository(() => storage);
    repo.save({ accessToken: 'mem', expiresAt: NOW + 1000 });
    repo.clear();
    expect(repo.read(NOW)).toBeNull();
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('쓰기가 실패하면 이전 로그인의 값을 지운다', () => {
    storage.data.set(
      SESSION_STORAGE_KEY,
      JSON.stringify({ accessToken: 'old', expiresAt: NOW + 1000 }),
    );
    storage.failWrites = true;
    createSessionRepository(() => storage).save(session);
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('저장소에 접근조차 못 하면 로그인 안 함', () => {
    const repo = createSessionRepository(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(repo.read(NOW)).toBeNull();
    repo.save(session);
    expect(repo.read(NOW)).toEqual(session);
    repo.clear();
    expect(repo.read(NOW)).toBeNull();
  });
});
