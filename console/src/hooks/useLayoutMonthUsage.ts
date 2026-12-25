import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { UsageReport } from '../types/usage';
import { useAuthFailure } from './useAuthFailure';

/** 마지막으로 보낸 요청에서 다시 부르기까지(042 SPEC "이번 달 사용량 요청"). */
export const LAYOUT_MONTH_USAGE_REFRESH_MS = 5 * 60_000;

function isTabVisible(): boolean {
  return document.visibilityState === 'visible';
}

/**
 * 레이아웃의 이번 달 사용량(042 SPEC "이번 달 사용량 요청"). 상단바 합계와 목록의 "{M}월 사용" 열이 함께 쓴다.
 * `month` 없이 불러 서버의 이번 달을 받는다.
 * - 처음과 경로(`pathname`)가 바뀔 때 부른다. 쿼리만 바뀌면(사용량의 달 이동) 부르지 않는다.
 * - 마지막으로 **보낸** 요청에서 5분 뒤 다시 부른다(탭이 보일 때만). 숨은 탭이면 건너뛰고,
 *   다시 보일 때 5분이 지났으면 바로 부른다. 어느 이유로든 요청을 보내면 5분을 다시 센다.
 * - 새 요청은 옛 요청을 취소한다. 다시 부르는 중·실패면 직전 값을 그대로 둔다(깜박이지 않게).
 * - 처음부터 값이 없으면 null. 실패는 알리지 않는다. 401만 로그인 화면으로 보낸다.
 */
export function useLayoutMonthUsage(): UsageReport | null {
  const { pathname } = useLocation();
  const handleAuthFailure = useAuthFailure();
  const [report, setReport] = useState<UsageReport | null>(null);
  // 요청 차례 번호. 타이머·탭 복귀 콜백에서만 올린다.
  const [tick, setTick] = useState(0);
  // 마지막으로 요청을 보낸 시각(ms). effect·이벤트 안에서만 읽고 쓴다.
  const lastSentRef = useRef<number | null>(null);

  const onFailure = useEffectEvent((error: unknown) => {
    handleAuthFailure(error);
  });
  const onMissingSession = useEffectEvent(() => {
    handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
  });

  useEffect(() => {
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      onMissingSession();
      return;
    }
    lastSentRef.current = Date.now();
    const controller = new AbortController();
    getUsage({
      token: session.accessToken,
      month: null,
      signal: controller.signal,
    }).then(
      (next) => {
        if (controller.signal.aborted) return;
        setReport(next);
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(error);
      },
    );
    // 숨은 탭에서 시간이 되면 다시 걸지 않는다. 다시 보일 때 아래 `visibilitychange`가 5분을 따져 부른다(SPEC).
    const timer = setTimeout(() => {
      if (isTabVisible()) setTick((value) => value + 1);
    }, LAYOUT_MONTH_USAGE_REFRESH_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pathname, tick]);

  useEffect(() => {
    function onVisibilityChange(): void {
      if (!isTabVisible()) return;
      const lastSent = lastSentRef.current;
      if (
        lastSent === null ||
        Date.now() - lastSent >= LAYOUT_MONTH_USAGE_REFRESH_MS
      ) {
        setTick((value) => value + 1);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return report;
}
