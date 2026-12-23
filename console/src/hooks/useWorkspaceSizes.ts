import { useEffect, useEffectEvent, useState } from 'react';
import { useLocation } from 'react-router';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaceSizes } from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { WorkspaceSizeOption } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';

/**
 * 크기 목록(`size`별 사양·단가, 025 SPEC "크기 목록"). 사이드바 요금 합계·목록의 요금 칸·상세의 사양이 쓴다.
 * 받기 전·실패면 null.
 * 처음 한 번 부르고, 실패한 상태에서만 경로(`pathname`)가 바뀔 때 다시 부른다. 성공하면 다시 부르지
 * 않는다(단가 변경은 드물고, 새로 고치면 새로 받는다). 첫 요청이 진행 중일 때 경로가 바뀌면 취소하고
 * 다시 보낸다(결과는 한 번 성공으로 같다). 실패는 알리지 않는다(요금 자리만 빈다).
 */
export function useWorkspaceSizes(): ReadonlyMap<
  string,
  WorkspaceSizeOption
> | null {
  const { pathname } = useLocation();
  const handleAuthFailure = useAuthFailure();
  const [sizes, setSizes] = useState<ReadonlyMap<
    string,
    WorkspaceSizeOption
  > | null>(null);
  const loaded = sizes !== null;

  const onFailure = useEffectEvent((error: unknown) => {
    handleAuthFailure(error);
  });
  const onMissingSession = useEffectEvent(() => {
    handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
  });

  useEffect(() => {
    if (loaded) return;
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
        setSizes(new Map(list.items.map((item) => [item.size, item])));
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(error);
      },
    );
    return () => controller.abort();
  }, [pathname, loaded]);

  return sizes;
}
