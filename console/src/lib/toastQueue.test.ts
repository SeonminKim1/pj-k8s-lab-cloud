import { describe, expect, it } from 'vitest';
import type { Toast, ToastTone } from '../types/toast';
import { MAX_TOASTS, toastQueueReducer, type ToastQueue } from './toastQueue';

function toast(id: number, tone: ToastTone = 'info', key = `k${id}`): Toast {
  return { id, key, tone, title: `m${id}`, detail: null, action: null };
}

function add(queue: ToastQueue, item: Toast): ToastQueue {
  return toastQueueReducer(queue, { type: 'add', toast: item });
}

const ids = (queue: ToastQueue): number[] => queue.map((item) => item.id);

describe('toastQueueReducer', () => {
  it('새 토스트를 맨 앞에 붙인다', () => {
    expect(ids(add(add([], toast(1)), toast(2)))).toEqual([2, 1]);
  });

  it('같은 key가 있으면 지우고 새 것을 맨 앞에 붙인다', () => {
    const queue = add(
      add(add([], toast(1, 'error', 'lab:stop')), toast(2)),
      toast(3, 'info', 'lab:stop'),
    );
    expect(ids(queue)).toEqual([3, 2]);
    expect(queue[0].tone).toBe('info');
  });

  it(`${MAX_TOASTS}개를 넘으면 가장 오래된 성공부터 뺀다`, () => {
    let queue: ToastQueue = [];
    queue = add(queue, toast(1, 'info'));
    queue = add(queue, toast(2, 'error'));
    queue = add(queue, toast(3, 'info'));
    queue = add(queue, toast(4, 'error'));
    expect(ids(queue)).toEqual([4, 3, 2]);
  });

  it('성공이 없으면 가장 오래된 것을 뺀다', () => {
    let queue: ToastQueue = [];
    for (const id of [1, 2, 3, 4]) queue = add(queue, toast(id, 'error'));
    expect(ids(queue)).toEqual([4, 3, 2]);
  });

  it('넘쳐도 방금 붙인 성공은 남는다(오래된 성공이 먼저 빠진다)', () => {
    let queue: ToastQueue = [];
    queue = add(queue, toast(1, 'info'));
    queue = add(queue, toast(2, 'error'));
    queue = add(queue, toast(3, 'error'));
    queue = add(queue, toast(4, 'info'));
    expect(ids(queue)).toEqual([4, 3, 2]);
  });

  it('실패만 가득할 때 성공이 오면 그 성공은 남고 가장 오래된 실패가 빠진다', () => {
    let queue: ToastQueue = [];
    for (const id of [1, 2, 3]) queue = add(queue, toast(id, 'error'));
    queue = add(queue, toast(4, 'info'));
    expect(ids(queue)).toEqual([4, 3, 2]);
  });

  it('지우기는 그 id만, 없는 id면 같은 목록을 돌려준다', () => {
    const queue = add(add([], toast(1)), toast(2));
    expect(ids(toastQueueReducer(queue, { type: 'remove', id: 1 }))).toEqual([
      2,
    ]);
    expect(toastQueueReducer(queue, { type: 'remove', id: 9 })).toBe(queue);
  });

  it('모두 지우기, 이미 비었으면 같은 목록', () => {
    const queue = add([], toast(1));
    expect(toastQueueReducer(queue, { type: 'clear' })).toEqual([]);
    const empty: ToastQueue = [];
    expect(toastQueueReducer(empty, { type: 'clear' })).toBe(empty);
  });
});
