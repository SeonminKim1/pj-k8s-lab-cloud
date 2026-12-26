import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaceSizes } from '../data/workspaceRepository';
import {
  AppError,
  ErrorCode,
  toErrorDetail,
  type ErrorDetail,
} from '../errors/AppError';
import { pricingView, type PricingView } from '../lib/pricing';
import type { WorkspaceSizeOption } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';
import { useQuotaContext } from './useQuotaContext';
import { useWorkspaceSizesContext } from './useWorkspaceSizesContext';

/** 요금 화면 상태(049 SPEC "화면 상태"). */
export type PricingState =
  | { status: 'loading' }
  | { status: 'failed'; error: ErrorDetail }
  | { status: 'ready'; view: PricingView };

export type PricingHandle = {
  state: PricingState;
  /** 실패 뒤 "다시 시도": 크기 목록을 다시 부른다. */
  retry: () => void;
};

/** 이 화면이 직접 부른 결과. 어느 시도의 결과인지 함께 둬서, 다시 시도하면 렌더에서 바로 불러오는 중이 된다. */
type OwnResult =
  | { attempt: number; sizes: readonly WorkspaceSizeOption[] }
  | { attempt: number; error: ErrorDetail };

/**
 * 요금 화면(`/pricing`). 레이아웃의 크기 목록이 있으면 언제나 그것을 쓴다(요청 없음, 화면 자체 상태보다 앞선다).
 * 없으면(받기 전·실패. 레이아웃은 둘을 구분하지 않는다) 직접 부른다. 쿼터는 레이아웃 Context에서 읽는다.
 * 화면을 떠나면 진행 중인 요청을 취소하고, 401은 로그인으로 보낸다.
 */
export function usePricing(): PricingHandle {
  const layoutSizes = useWorkspaceSizesContext();
  const { state: quota } = useQuotaContext();
  const handleAuthFailure = useAuthFailure();
  const [attempt, setAttempt] = useState(0);
  const [own, setOwn] = useState<OwnResult | null>(null);
  const hasLayoutSizes = layoutSizes !== null;

  const onLoaded = useEffectEvent(
    (tried: number, sizes: readonly WorkspaceSizeOption[]) => {
      setOwn({ attempt: tried, sizes });
    },
  );
  const onFailure = useEffectEvent((tried: number, error: unknown) => {
    if (handleAuthFailure(error)) return;
    setOwn({ attempt: tried, error: toErrorDetail(error) });
  });
  const onMissingSession = useEffectEvent(() => {
    handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
  });

  useEffect(() => {
    if (hasLayoutSizes) return;
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      onMissingSession();
      return;
    }
    const controller = new AbortController();
    listWorkspaceSizes({
      token: session.accessToken,
      signal: controller.signal,
    }).then(
      (list) => {
        if (controller.signal.aborted) return;
        onLoaded(attempt, list.items);
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(attempt, error);
      },
    );
    return () => controller.abort();
  }, [attempt, hasLayoutSizes]);

  // Map은 넣은 순서를 지키므로 API 순서 그대로다.
  const sizes = useMemo(
    () => (layoutSizes === null ? null : [...layoutSizes.values()]),
    [layoutSizes],
  );
  const current = own?.attempt === attempt ? own : null;
  const ready =
    sizes ?? (current !== null && 'sizes' in current ? current.sizes : null);

  const state = useMemo((): PricingState => {
    if (ready !== null) {
      return { status: 'ready', view: pricingView({ sizes: ready, quota }) };
    }
    if (current !== null && 'error' in current) {
      return { status: 'failed', error: current.error };
    }
    return { status: 'loading' };
  }, [ready, current, quota]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { state, retry };
}
