import {
  useCallback,
  useEffect,
  useEffectEvent,
  useReducer,
  useState,
} from 'react';
import { useSearchParams } from 'react-router';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode, toErrorDetail } from '../errors/AppError';
import {
  addMonths,
  compareMonth,
  currentKoreaMonth,
  formatMonthParam,
  parseMonth,
} from '../lib/usageMonth';
import {
  initialUsageState,
  pendingMonth,
  selectUsageView,
  usageReducer,
  usageRequestKey,
  visibleMonthOf,
  type UsageState,
} from '../lib/usageReducer';
import type { UsageMonth } from '../types/usage';
import { useAuthFailure } from './useAuthFailure';
import type { QuotaHandle } from './useQuota';
import { useQuotaContext } from './useQuotaContext';

/** 사용량 화면 hook의 결과. */
export type UsageHandle = {
  /** 그릴 상태. URL이 바뀐 첫 렌더부터 불러오는 중이다(옛 달의 값을 내지 않는다). */
  view: UsageState;
  /** 보이는 달(모르면 null). */
  visibleMonth: UsageMonth | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  /** 다음 달로 가면 그 달이 마지막(다음 달 버튼이 꺼짐)인지. 초점을 미리 옮기는 데 쓴다. */
  nextIsLast: boolean;
  /** 한 달 앞으로(URL `push`). */
  goPrev: () => void;
  /** 한 달 뒤로(URL `push`). 다음 달의 끝(이번 달과 서버의 지금 달 중 이른 쪽) 뒤로는 가지 않는다. */
  goNext: () => void;
  /** 같은 달을 다시 불러온다(새로 고침·다시 시도). 진행 중인 요청은 취소한다. */
  reload: () => void;
  /** 레이아웃의 쿼터("지금 실행 중인 자원"). 달과 무관하고, 새로 고침이 다시 부르지 않는다(029 SPEC). */
  quota: QuotaHandle;
};

/**
 * 사용량 화면의 상태와 흐름(SPEC "고른 달", "화면 상태").
 * - 다음 달은 이번 달(브라우저)과 서버가 마지막으로 알려 준 지금 달 중 이른 쪽까지만 간다.
 * - 고른 달은 URL `month`(반복되면 마지막 값)에만 둔다. 틀렸거나 이번 달(브라우저 시계의 한국 달) 뒤면
 *   `month` 없이 요청하고 URL에서 `month`를 지운다(`replace`).
 * - 요청은 (달, 다시 부르기 횟수) 키마다 effect 하나가 보낸다. 키가 바뀌거나 화면을 떠나면 옛 요청을
 *   취소하고 그 결과는 버린다.
 */
export function useUsage(): UsageHandle {
  const [searchParams, setSearchParams] = useSearchParams();
  const handleAuthFailure = useAuthFailure();
  const quota = useQuotaContext();
  const [state, dispatch] = useReducer(usageReducer, initialUsageState);
  const [attempt, setAttempt] = useState(0);

  // 이번 달은 렌더 중에 시계를 읽지 않도록 마운트할 때 정하고, 새로 고침마다 다시 정한다.
  // 화면을 연 채 달이 바뀌면 새로 고침 전까지 다음 달 버튼이 꺼진 채다(서버가 아니라 표시만 늦다).
  const [current, setCurrent] = useState(() => currentKoreaMonth(new Date()));
  // 서버가 정한 지금 달(`month` 없는 요청의 응답). 브라우저 시계가 앞서도 다음 달은 여기까지만 간다.
  // 새로 고침 때 이번 달과 함께 지운다(화면을 연 채 달이 바뀌면 새로 고침으로 풀리게).
  const [serverMonth, setServerMonth] = useState<UsageMonth | null>(null);
  const lastMonth =
    serverMonth !== null && compareMonth(serverMonth, current) < 0
      ? serverMonth
      : current;
  const rawMonth = searchParams.getAll('month').at(-1) ?? null;
  const parsed = parseMonth(rawMonth);
  const urlMonth =
    parsed !== null && compareMonth(parsed, current) <= 0 ? parsed : null;
  // 요청과 키에는 문자열을 쓴다(렌더마다 새 객체라 effect 의존성에 둘 수 없다).
  const monthParam = urlMonth === null ? null : formatMonthParam(urlMonth);
  const shouldClearMonth = rawMonth !== null && urlMonth === null;
  const key = usageRequestKey(monthParam, attempt);

  const view = selectUsageView({
    state,
    key,
    month: pendingMonth({ state, month: urlMonth }),
  });
  const visibleMonth = visibleMonthOf(view);
  const prevMonth = visibleMonth === null ? null : addMonths(visibleMonth, -1);
  const canGoPrev = prevMonth !== null;
  const canGoNext =
    visibleMonth !== null && compareMonth(visibleMonth, lastMonth) < 0;

  // 틀린 `month`는 주소에서 지운다. 요청은 이미 `month` 없이 갔고, 지워도 키가 같아 다시 가지 않는다.
  useEffect(() => {
    if (!shouldClearMonth) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('month');
        return next;
      },
      { replace: true },
    );
  }, [shouldClearMonth, setSearchParams]);

  // 경로가 바뀌어 handleAuthFailure가 새로 만들어져도 요청을 다시 보내지 않게 effect 밖에 둔다.
  const onStart = useEffectEvent((requestKey: string, month: string | null) => {
    dispatch({
      type: 'started',
      key: requestKey,
      month: pendingMonth({ state, month: parseMonth(month) }),
    });
  });
  const onFailure = useEffectEvent((requestKey: string, error: unknown) => {
    if (handleAuthFailure(error)) return;
    dispatch({ type: 'failed', key: requestKey, error: toErrorDetail(error) });
  });
  // 토큰이 없으면 상태를 바꾸지 않고 로그인 화면으로만 보낸다.
  const onMissingSession = useEffectEvent(() => {
    handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
  });

  useEffect(() => {
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      onMissingSession();
      return;
    }
    onStart(key, monthParam);
    const controller = new AbortController();
    getUsage({
      token: session.accessToken,
      month: parseMonth(monthParam),
      signal: controller.signal,
    }).then(
      (report) => {
        if (controller.signal.aborted) return;
        if (monthParam === null) setServerMonth(report.month);
        dispatch({ type: 'loaded', key, report });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(key, error);
      },
    );
    return () => controller.abort();
  }, [key, monthParam]);

  const moveTo = useCallback(
    (month: UsageMonth | null) => {
      if (month === null) return;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('month');
        next.set('month', formatMonthParam(month));
        return next;
      });
    },
    [setSearchParams],
  );

  const nextMonth =
    canGoNext && visibleMonth !== null ? addMonths(visibleMonth, 1) : null;
  const nextIsLast =
    nextMonth !== null && compareMonth(nextMonth, lastMonth) >= 0;
  const goPrev = useCallback(() => moveTo(prevMonth), [moveTo, prevMonth]);
  const goNext = useCallback(() => moveTo(nextMonth), [moveTo, nextMonth]);
  const reload = useCallback(() => {
    setCurrent(currentKoreaMonth(new Date()));
    setServerMonth(null);
    setAttempt((value) => value + 1);
  }, []);

  return {
    view,
    visibleMonth,
    canGoPrev,
    canGoNext,
    nextIsLast,
    goPrev,
    goNext,
    reload,
    quota,
  };
}
