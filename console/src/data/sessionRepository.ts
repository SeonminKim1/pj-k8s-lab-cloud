import { isSessionValid, parseSession } from '../lib/session';
import type { Session } from '../types/auth';

/** 로그인 상태 저장소. 형식을 바꾸면 키 버전을 올린다(옛 값은 읽지 않는다). */
export type SessionRepository = {
  /** 유효한 세션. 없거나 깨졌거나 만료면 지우고 null. */
  read(now: number): Session | null;
  save(session: Session): void;
  clear(): void;
};

export const SESSION_STORAGE_KEY = 'k8slab.auth.v1';

/**
 * `localStorage`를 감싼 세션 저장소를 만든다. 쓰기가 실패하면(사파리 사생활 보호 모드 등)
 * 그때만 메모리에 둔다. 항상 메모리에 두면 다른 탭의 로그아웃이 반영되지 않는다.
 */
export function createSessionRepository(
  getStorage: () => Storage,
): SessionRepository {
  let memorySession: Session | null = null;

  function removeStored(): void {
    try {
      getStorage().removeItem(SESSION_STORAGE_KEY);
    } catch {
      // 저장소를 쓸 수 없으면 지울 것도 없다.
    }
  }

  return {
    read(now) {
      if (memorySession !== null) {
        if (isSessionValid(memorySession, now)) return memorySession;
        memorySession = null;
        return null;
      }
      let raw: string | null;
      try {
        raw = getStorage().getItem(SESSION_STORAGE_KEY);
      } catch {
        return null;
      }
      const session = parseSession(raw, now);
      if (session === null && raw !== null) removeStored();
      return session;
    },
    save(session) {
      try {
        getStorage().setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
        memorySession = null;
      } catch {
        memorySession = session;
        // 이전 로그인의 값이 남아 있으면 새로고침 뒤 그 세션으로 돌아가므로 지운다.
        removeStored();
      }
    },
    clear() {
      memorySession = null;
      removeStored();
    },
  };
}

/** 앱이 쓰는 세션 저장소. */
export const sessionRepository: SessionRepository = createSessionRepository(
  () => window.localStorage,
);
