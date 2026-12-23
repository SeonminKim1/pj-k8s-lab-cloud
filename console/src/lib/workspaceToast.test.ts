import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  actionLabel,
  failureToast,
  isRetryable,
  retrySkippedToast,
  successToast,
  toastKey,
} from './workspaceToast';

describe('successToast', () => {
  it('만들기·시작·삭제는 다음 동작 없이 "요청" 문구', () => {
    expect(successToast('lab1', 'create')).toEqual({
      key: 'lab1:create',
      tone: 'info',
      message: 'lab1을(를) 만들고 있어요. 준비되면 열 수 있어요.',
      next: null,
    });
    expect(successToast('lab1', 'start')?.message).toBe(
      'lab1 시작을 요청했어요. 준비되면 과금이 시작돼요.',
    );
    expect(successToast('lab1', 'start')?.next).toBeNull();
    expect(successToast('lab1', 'delete')?.message).toBe(
      'lab1 삭제를 요청했어요. 정리가 끝나면 목록에서 사라져요.',
    );
    expect(successToast('lab1', 'delete')?.next).toBeNull();
  });

  it('중지는 사용량 보기를 붙인다', () => {
    expect(successToast('lab1', 'stop')).toEqual({
      key: 'lab1:stop',
      tone: 'info',
      message:
        'lab1 중지를 요청했어요. 파일은 그대로 남고, 중지되면 과금도 멈춰요.',
      next: 'usage',
    });
  });

  it('열기는 띄우지 않는다', () => {
    expect(successToast('lab1', 'open')).toBeNull();
  });
});

describe('failureToast', () => {
  it.each(['stop', 'start', 'delete'] as const)(
    '%s의 네트워크·500 실패는 다시 시도',
    (action) => {
      for (const error of [ErrorCode.NETWORK_ERROR, ErrorCode.UNKNOWN_ERROR]) {
        expect(failureToast({ name: 'lab1', action, error })).toEqual({
          key: toastKey('lab1', action),
          tone: 'error',
          message: `lab1 ${actionLabel(action)}에 실패했어요. ${error.message}`,
          next: 'retry',
        });
      }
    },
  );

  it('대상 없음은 다시 시도하지 않는다', () => {
    expect(
      failureToast({
        name: 'lab1',
        action: 'stop',
        error: ErrorCode.WORKSPACE_NOT_FOUND,
      }).next,
    ).toBeNull();
  });

  it('열기 실패는 이름을 붙이고 다시 시도하지 않는다', () => {
    expect(
      failureToast({
        name: 'lab1',
        action: 'open',
        error: ErrorCode.POPUP_BLOCKED,
      }),
    ).toEqual({
      key: 'lab1:open',
      tone: 'error',
      message: `lab1 열기에 실패했어요. ${ErrorCode.POPUP_BLOCKED.message}`,
      next: null,
    });
    expect(
      failureToast({
        name: 'lab1',
        action: 'open',
        error: ErrorCode.NETWORK_ERROR,
      }).next,
    ).toBeNull();
  });
});

describe('retrySkippedToast', () => {
  it('같은 key의 info 안내', () => {
    expect(retrySkippedToast('lab1', 'delete')).toEqual({
      key: 'lab1:delete',
      tone: 'info',
      message:
        'lab1의 상태가 바뀌어 다시 시도하지 않았어요. 목록을 확인해 주세요.',
      next: null,
    });
  });
});

describe('isRetryable', () => {
  it('중지·시작·삭제만', () => {
    expect(
      (['create', 'stop', 'start', 'delete', 'open'] as const).map((action) =>
        isRetryable(action),
      ),
    ).toEqual([false, true, true, true, false]);
  });
});
