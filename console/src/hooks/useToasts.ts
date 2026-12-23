import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router';
import { toastQueueReducer, type ToastQueue } from '../lib/toastQueue';
import type { ToastHold, ToastHoldReason, ToastInput } from '../types/toast';
import { usePageVisible } from './usePageVisible';

/** 성공(`info`) 토스트가 사라지기까지의 시간(SPEC "토스트 > 사라짐"). */
export const TOAST_DURATION_MS = 5_000;

/** 화면이 토스트를 띄우고 닫는 함수(Context로 나눈다). 둘 다 안정된 함수다. */
export type ToastApi = {
  show: (input: ToastInput) => void;
  dismiss: (id: number) => void;
};

/** 레이아웃이 쓰는 값: 토스트 목록과 영역 컴포넌트가 부를 멈춤 콜백. */
export type ToastsHandle = ToastApi & {
  /** Context에 넣을 값. 늘 같은 객체다(토스트가 바뀌어도 읽는 화면이 다시 그려지지 않는다). */
  api: ToastApi;
  toasts: ToastQueue;
  /** 토스트 하나의 멈춤 원인을 켜고 끈다(마우스가 올라감, 초점이 안에 있음). */
  setHold: (hold: ToastHold) => void;
};

/**
 * 레이아웃의 토스트 목록과 사라짐 타이머(PLAN "설계 결정").
 * - 성공 토스트마다 마감 시각을 두고, 목록·멈춤·탭 보임이 바뀔 때 effect가 남은 시간으로 타이머를 다시 건다
 *   (다른 토스트가 붙어도 이미 세던 것은 처음부터 다시 세지 않는다). cleanup이 타이머를 모두 지운다.
 * - 멈추거나 탭이 숨으면 마감을 지운다. 다시 세기 시작하면 5초를 처음부터 센다.
 * - 경로(`pathname`)가 바뀌면 모두 지운다. 쿼리만 바뀌면 그대로 둔다.
 */
export function useToasts(): ToastsHandle {
  const [toasts, dispatch] = useReducer(toastQueueReducer, []);
  const [held, setHeld] = useState<ReadonlySet<number>>(() => new Set());
  const visible = usePageVisible();
  const { pathname } = useLocation();
  const nextIdRef = useRef(1);
  const reasonsRef = useRef(new Map<number, Set<ToastHoldReason>>());
  const deadlinesRef = useRef(new Map<number, number>());

  // 지금 보이는 토스트. `show`가 같은 key의 옛 토스트를 찾는 데 쓴다(렌더 뒤 effect에서 맞춘다).
  const toastsRef = useRef<ToastQueue>([]);

  const show = useCallback((input: ToastInput) => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    // 같은 key의 토스트는 새 id로 바뀌어 새 요소가 된다. 마우스가 그 자리에 있어도 새 요소에는 mouseenter가
    // 오지 않으므로 마우스 멈춤을 넘긴다. 초점은 옛 요소와 함께 사라지므로 넘기지 않는다.
    const replaced = toastsRef.current.find((toast) => toast.key === input.key);
    const carryHover =
      replaced !== undefined &&
      reasonsRef.current.get(replaced.id)?.has('hover') === true;
    if (carryHover) {
      reasonsRef.current.set(id, new Set<ToastHoldReason>(['hover']));
    }
    // 멈춤 기록에서 이미 사라진 토스트(시간·넘침·바뀜으로 빠짐)를 함께 지운다.
    const live = new Set(toastsRef.current.map((toast) => toast.id));
    if (replaced !== undefined) live.delete(replaced.id);
    setHeld((current) => {
      const next = new Set([...current].filter((heldId) => live.has(heldId)));
      if (carryHover) next.add(id);
      const same =
        next.size === current.size && [...next].every((x) => current.has(x));
      return same ? current : next;
    });
    dispatch({ type: 'add', toast: { ...input, id } });
  }, []);

  const dismiss = useCallback((id: number) => {
    dispatch({ type: 'remove', id });
    // 마우스를 올린 채 닫으면 멈춤이 풀리지 않으므로 여기서 뺀다.
    reasonsRef.current.delete(id);
    setHeld((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const setHold = useCallback(({ id, reason, held: isHeld }: ToastHold) => {
    const reasons = reasonsRef.current.get(id) ?? new Set<ToastHoldReason>();
    if (isHeld) reasons.add(reason);
    else reasons.delete(reason);
    if (reasons.size === 0) reasonsRef.current.delete(id);
    else reasonsRef.current.set(id, reasons);
    const nowHeld = reasons.size > 0;
    setHeld((current) => {
      if (current.has(id) === nowHeld) return current;
      const next = new Set(current);
      if (nowHeld) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // 경로가 바뀌면 모두 지운다(SPEC "화면을 옮기면 모두 지운다"). effect가 아니라 렌더 중에 지운다: 자식 effect가
  // 먼저 돌므로 effect로 지우면 새 화면이 마운트 때 띄운 토스트까지 지우고, 옛 토스트가 새 화면에 한 번 그려진다.
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    dispatch({ type: 'clear' });
  }

  useEffect(() => {
    const deadlines = deadlinesRef.current;
    const ids = new Set(toasts.map((toast) => toast.id));
    // 사라진 토스트의 기록을 지운다.
    for (const id of deadlines.keys()) if (!ids.has(id)) deadlines.delete(id);
    toastsRef.current = toasts;
    for (const id of reasonsRef.current.keys()) {
      if (!ids.has(id)) reasonsRef.current.delete(id);
    }

    const now = Date.now();
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const toast of toasts) {
      if (toast.tone !== 'info') continue;
      if (!visible || held.has(toast.id)) {
        deadlines.delete(toast.id);
        continue;
      }
      let deadline = deadlines.get(toast.id);
      if (deadline === undefined) {
        deadline = now + TOAST_DURATION_MS;
        deadlines.set(toast.id, deadline);
      }
      const id = toast.id;
      timers.push(
        setTimeout(
          () => dispatch({ type: 'remove', id }),
          Math.max(deadline - now, 0),
        ),
      );
    }
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [toasts, held, visible]);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  return useMemo(
    () => ({ api, toasts, show, dismiss, setHold }),
    [api, toasts, show, dismiss, setHold],
  );
}
