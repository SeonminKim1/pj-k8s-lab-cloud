import type { Toast } from '../types/toast';

/** 한 번에 보이는 토스트 수(SPEC "토스트 > 쌓임"). */
export const MAX_TOASTS = 3;

/** 토스트 목록. 맨 앞이 가장 새 것(화면의 맨 위)이다. */
export type ToastQueue = readonly Toast[];

/** 토스트 목록을 바꾸는 동작. */
export type ToastQueueAction =
  | { type: 'add'; toast: Toast }
  | { type: 'remove'; id: number }
  | { type: 'clear' };

/**
 * 넘친 만큼 뺀다. 방금 붙인 것(맨 앞)은 빼지 않는다(결과를 보지 못하고 사라지지 않게). 나머지에서 오래된
 * 성공(`info`)부터, 성공이 없으면 가장 오래된 것부터.
 */
function trim(queue: Toast[]): Toast[] {
  const result = [...queue];
  while (result.length > MAX_TOASTS) {
    let index = result.findLastIndex(
      (toast, i) => i > 0 && toast.tone === 'info',
    );
    if (index === -1) index = result.length - 1;
    result.splice(index, 1);
  }
  return result;
}

/**
 * 토스트 목록 전이.
 * - 추가: 같은 `key`가 있으면 지우고 새 것을 맨 앞에 붙인다(새 id라 사라짐 시간도 다시 센다).
 * - 지우기: 없는 id면 그대로 돌려준다(타이머와 닫기 버튼이 겹쳐도 된다).
 */
export function toastQueueReducer(
  queue: ToastQueue,
  action: ToastQueueAction,
): ToastQueue {
  switch (action.type) {
    case 'add': {
      const rest = queue.filter((toast) => toast.key !== action.toast.key);
      return trim([action.toast, ...rest]);
    }
    case 'remove':
      if (!queue.some((toast) => toast.id === action.id)) return queue;
      return queue.filter((toast) => toast.id !== action.id);
    case 'clear':
      return queue.length === 0 ? queue : [];
  }
}
