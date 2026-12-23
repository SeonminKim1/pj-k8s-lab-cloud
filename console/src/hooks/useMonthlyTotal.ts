import { useEffect, useEffectEvent, useState } from 'react';
import { useLocation } from 'react-router';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { MonthlyTotal } from '../types/usage';
import { useAuthFailure } from './useAuthFailure';

/**
 * 상단바의 그 달 금액(SPEC "상단바 이번 달 금액"). `month` 없이 불러 서버의 이번 달을 받는다.
 * - 처음과 경로(`pathname`)가 바뀔 때 부른다. 쿼리만 바뀌면(사용량의 달 이동) 부르지 않는다.
 * - 새 요청은 옛 요청을 취소한다. 다시 부르는 중·실패면 직전 값을 그대로 둔다(깜박이지 않게).
 * - 처음부터 값이 없으면 null. 실패는 알리지 않는다. 401만 로그인 화면으로 보낸다.
 */
export function useMonthlyTotal(): MonthlyTotal | null {
  const { pathname } = useLocation();
  const handleAuthFailure = useAuthFailure();
  const [total, setTotal] = useState<MonthlyTotal | null>(null);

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
    const controller = new AbortController();
    getUsage({
      token: session.accessToken,
      month: null,
      signal: controller.signal,
    }).then(
      (report) => {
        if (controller.signal.aborted) return;
        setTotal({ month: report.month, amount: report.total.amount });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(error);
      },
    );
    return () => controller.abort();
  }, [pathname]);

  return total;
}
