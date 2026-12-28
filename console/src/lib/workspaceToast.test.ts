import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  actionLabel,
  failureToast,
  isRetryable,
  retrySkippedToast,
  copyAnnouncement,
  successToast,
  toastKey,
  type WorkspaceToastContent,
} from './workspaceToast';
import { toastSpeech } from './toastText';

/** 제목·설명을 이은 한 문장(나누기 전 문구와 같아야 한다, 050). */
function speech(content: WorkspaceToastContent | null): string | null {
  return content === null ? null : toastSpeech(content);
}

describe('successToast', () => {
  it('만들기·시작·삭제는 다음 동작 없이 "요청" 문구', () => {
    expect(successToast('lab1', 'create')).toEqual({
      key: 'lab1:create',
      tone: 'info',
      title: 'lab1을(를) 만들고 있어요',
      detail: '준비되면 열 수 있어요.',
      next: null,
    });
    expect(speech(successToast('lab1', 'start'))).toBe(
      'lab1 시작을 요청했어요. 준비되면 과금이 시작돼요.',
    );
    expect(successToast('lab1', 'start')?.next).toBeNull();
    expect(speech(successToast('lab1', 'delete'))).toBe(
      'lab1 삭제를 요청했어요. 정리가 끝나면 목록에서 사라져요.',
    );
    expect(successToast('lab1', 'delete')?.next).toBeNull();
  });

  it('중지는 사용량 보기를 붙인다', () => {
    expect(successToast('lab1', 'stop')).toEqual({
      key: 'lab1:stop',
      tone: 'info',
      title: 'lab1 중지를 요청했어요',
      detail: '파일은 그대로 남고, 중지되면 과금도 멈춰요.',
      next: 'usage',
    });
  });

  it('열기는 띄우지 않는다', () => {
    expect(successToast('lab1', 'open')).toBeNull();
  });

  it('복사 성공은 토스트를 띄우지 않는다(053)', () => {
    expect(successToast('lab1', 'copyUrl')).toBeNull();
    expect(successToast('lab1', 'copyToken')).toBeNull();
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
          title: `lab1 ${actionLabel(action)}에 실패했어요`,
          detail: error.message,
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
      title: 'lab1 열기에 실패했어요',
      detail: ErrorCode.POPUP_BLOCKED.message,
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

describe('failureToast 복사', () => {
  it('복사 실패는 다시 시도하지 않는다(버튼을 다시 누른다)', () => {
    expect(
      failureToast({
        name: 'lab1',
        action: 'copyToken',
        error: ErrorCode.NETWORK_ERROR,
      }),
    ).toEqual({
      key: 'lab1:copyToken',
      tone: 'error',
      title: 'lab1 토큰 복사에 실패했어요',
      detail: ErrorCode.NETWORK_ERROR.message,
      next: null,
    });
    expect(
      speech(
        failureToast({
          name: 'lab1',
          action: 'copyUrl',
          error: ErrorCode.CLIPBOARD_WRITE_FAILED,
        }),
      ),
    ).toBe(
      'lab1 접속 URL 복사에 실패했어요. 브라우저가 클립보드 쓰기를 막았어요.',
    );
  });
});

describe('retrySkippedToast', () => {
  it('같은 key의 error 안내(요청을 보내지 않아 성공처럼 보이지 않게)', () => {
    expect(retrySkippedToast('lab1', 'delete')).toEqual({
      key: 'lab1:delete',
      tone: 'error',
      title: 'lab1의 상태가 바뀌어 다시 시도하지 않았어요',
      detail: '지금 상태를 확인해 주세요.',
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

describe('copyAnnouncement', () => {
  it('복사 대상과 이름을 말하고 토큰 원문은 없다(053)', () => {
    expect(copyAnnouncement('lab1', 'copyUrl')).toBe(
      'lab1 접속 URL을 복사했어요',
    );
    expect(copyAnnouncement('lab1', 'copyToken')).toBe(
      'lab1 토큰을 복사했어요',
    );
  });
});
