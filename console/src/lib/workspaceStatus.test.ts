import { describe, expect, it } from 'vitest';
import type {
  DesiredState,
  DisplayStatus,
  WorkspaceStatus,
} from '../types/workspace';
import {
  FAILURE_MESSAGES,
  FAILURE_SHORT_LABELS,
  FAST_POLL_MS,
  SLOW_POLL_MS,
  availableActions,
  failureMessage,
  failureShortLabel,
  failureTextOf,
  isIdleStopped,
  tableStatusHintOf,
  isTransitioning,
  nextPollDelayMs,
  toDisplayStatus,
} from './workspaceStatus';

const URL = 'http://w1.127.0.0.1.sslip.io:8080/';

function ws(
  status: WorkspaceStatus,
  desiredState: DesiredState,
  url: string | null = URL,
): { status: WorkspaceStatus; desiredState: DesiredState; url: string | null } {
  return { status, desiredState, url };
}

describe('toDisplayStatus', () => {
  it.each<[WorkspaceStatus, DesiredState, DisplayStatus]>([
    ['deleting', 'running', 'deleting'],
    ['deleting', 'stopped', 'deleting'],
    ['failed', 'running', 'failed'],
    ['failed', 'stopped', 'failed'],
    ['pending', 'stopped', 'stopping'],
    ['running', 'stopped', 'stopping'],
    ['stopped', 'running', 'starting'],
    ['pending', 'running', 'pending'],
    ['running', 'running', 'running'],
    ['stopped', 'stopped', 'stopped'],
  ])('status %s + desired %s → %s', (status, desired, expected) => {
    expect(toDisplayStatus(ws(status, desired))).toBe(expected);
  });

  it.each<[WorkspaceStatus, DesiredState]>([
    ['unknown', 'running'],
    ['running', 'unknown'],
    ['deleting', 'unknown'],
    ['unknown', 'unknown'],
  ])('status %s + desired %s → unknown', (status, desired) => {
    expect(toDisplayStatus(ws(status, desired))).toBe('unknown');
  });
});

describe('isTransitioning', () => {
  it.each<[DisplayStatus, boolean]>([
    ['deleting', true],
    ['stopping', true],
    ['starting', true],
    ['pending', true],
    ['failed', false],
    ['running', false],
    ['stopped', false],
    ['unknown', false],
  ])('%s → %s', (status, expected) => {
    expect(isTransitioning(status)).toBe(expected);
  });
});

describe('availableActions', () => {
  it('실행 중: 열기·중지·삭제 켜짐, 시작 숨김', () => {
    expect(availableActions(ws('running', 'running'), false)).toEqual({
      open: 'enabled',
      stop: 'enabled',
      start: 'hidden',
      delete: 'enabled',
    });
  });

  it('중지됨: 시작·삭제 켜짐, 열기 꺼짐, 중지 숨김', () => {
    expect(availableActions(ws('stopped', 'stopped'), false)).toEqual({
      open: 'disabled',
      stop: 'hidden',
      start: 'enabled',
      delete: 'enabled',
    });
  });

  it('실행 중이어도 url이 없으면 열기 꺼짐', () => {
    expect(availableActions(ws('running', 'running', null), false).open).toBe(
      'disabled',
    );
  });

  it('중지 중(아직 running)에는 열기 꺼짐, 시작은 켜짐', () => {
    expect(availableActions(ws('running', 'stopped'), false)).toEqual({
      open: 'disabled',
      stop: 'hidden',
      start: 'enabled',
      delete: 'enabled',
    });
  });

  it('준비 중: 열기 꺼짐, 중지·삭제 켜짐', () => {
    expect(availableActions(ws('pending', 'running'), false)).toEqual({
      open: 'disabled',
      stop: 'enabled',
      start: 'hidden',
      delete: 'enabled',
    });
  });

  it('실패: 열기 꺼짐, desired에 맞는 버튼과 삭제 켜짐', () => {
    expect(availableActions(ws('failed', 'running'), false)).toEqual({
      open: 'disabled',
      stop: 'enabled',
      start: 'hidden',
      delete: 'enabled',
    });
  });

  it('삭제 중: 보이는 버튼 모두 꺼짐', () => {
    expect(availableActions(ws('deleting', 'running'), false)).toEqual({
      open: 'disabled',
      stop: 'disabled',
      start: 'hidden',
      delete: 'disabled',
    });
  });

  it('처리 중이면 보이는 버튼 모두 꺼짐', () => {
    expect(availableActions(ws('running', 'running'), true)).toEqual({
      open: 'disabled',
      stop: 'disabled',
      start: 'hidden',
      delete: 'disabled',
    });
  });

  it('모르는 status면 보이는 버튼 모두 꺼짐', () => {
    expect(availableActions(ws('unknown', 'running'), false)).toEqual({
      open: 'disabled',
      stop: 'disabled',
      start: 'hidden',
      delete: 'disabled',
    });
  });

  it('모르는 desired면 중지·시작 숨김, 나머지 꺼짐', () => {
    expect(availableActions(ws('running', 'unknown'), false)).toEqual({
      open: 'disabled',
      stop: 'hidden',
      start: 'hidden',
      delete: 'disabled',
    });
  });
});

describe('failureMessage', () => {
  it.each([
    [
      'quota_exceeded',
      '동시 실행 한도를 넘었어요. 1분마다 다시 확인해서, 다른 workspace를 중지해 자리가 나면 자동으로 시작해요.',
    ],
    [
      'image_pull_failed',
      '실행 이미지를 받지 못했어요. 잠시 후 자동으로 다시 시도해요.',
    ],
    [
      'crash_loop',
      '노트북이 계속 종료되고 있어요. 중지했다가 다시 시작해 보세요.',
    ],
    [
      'unschedulable',
      '지금은 실행할 자리가 없어요. 자리가 나면 자동으로 시작해요.',
    ],
    ['invalid_manifest', '실행 설정이 거절됐어요. 관리자에게 문의해 주세요.'],
    [
      'tenant_not_found',
      '계정 정보를 찾지 못했어요. 관리자에게 문의해 주세요.',
    ],
  ])('%s', (reason, message) => {
    expect(failureMessage(reason)).toBe(message);
  });

  it.each([['oom_killed'], ['toString'], [null]])(
    '%s → 공통 문구',
    (reason) => {
      expect(failureMessage(reason)).toBe('알 수 없는 이유로 실패했어요.');
    },
  );
});

describe('failureTextOf', () => {
  it('표시 상태가 실패면 사유 문구', () => {
    expect(
      failureTextOf({
        status: 'failed',
        desiredState: 'running',
        reason: 'crash_loop',
      }),
    ).toBe('노트북이 계속 종료되고 있어요. 중지했다가 다시 시작해 보세요.');
  });

  it.each<[WorkspaceStatus, DesiredState]>([
    ['running', 'running'],
    ['deleting', 'running'],
    // 원하는 상태를 모르면 표시 상태가 알 수 없음이라 사유를 숨긴다.
    ['failed', 'unknown'],
  ])('status %s + desired %s → null', (status, desiredState) => {
    expect(
      failureTextOf({ status, desiredState, reason: 'crash_loop' }),
    ).toBeNull();
  });
});

describe('isIdleStopped', () => {
  it.each<[WorkspaceStatus, DesiredState]>([
    ['stopped', 'stopped'], // 중지됨
    ['running', 'stopped'], // 중지 중
    ['pending', 'stopped'], // 중지 중
  ])('idle + status %s + desired %s → true', (status, desiredState) => {
    expect(isIdleStopped({ status, desiredState, stopReason: 'idle' })).toBe(
      true,
    );
  });

  it.each(['user', null] as const)('stopReason %j면 false', (stopReason) => {
    expect(
      isIdleStopped({ status: 'stopped', desiredState: 'stopped', stopReason }),
    ).toBe(false);
  });

  it.each<[WorkspaceStatus, DesiredState]>([
    ['failed', 'stopped'], // 실패 안내가 먼저
    ['deleting', 'stopped'], // 삭제 중
    ['unknown', 'stopped'], // 알 수 없음
    ['stopped', 'unknown'], // 알 수 없음
    ['running', 'running'], // 실행 중
    ['stopped', 'running'], // 시작 중
  ])('idle이어도 status %s + desired %s → false', (status, desiredState) => {
    expect(isIdleStopped({ status, desiredState, stopReason: 'idle' })).toBe(
      false,
    );
  });
});

describe('failureShortLabel', () => {
  it.each([
    ['quota_exceeded', '실행 한도 초과'],
    ['image_pull_failed', '이미지 오류'],
    ['crash_loop', '계속 종료됨'],
    ['unschedulable', '자리 없음'],
    ['invalid_manifest', '설정 거절'],
    ['tenant_not_found', '계정 오류'],
  ])('%s → %s', (reason, label) => {
    expect(failureShortLabel(reason)).toBe(label);
  });

  it.each([null, 'something_new', 'toString', '__proto__'])(
    '모르는 코드·null(%s)은 "기타 오류"',
    (reason) => {
      expect(failureShortLabel(reason)).toBe('기타 오류');
    },
  );

  it('짧은 사유와 문장은 코드 목록이 같다(한쪽에만 더하면 실패)', () => {
    expect(Object.keys(FAILURE_SHORT_LABELS).sort()).toEqual(
      Object.keys(FAILURE_MESSAGES).sort(),
    );
  });

  it('짧은 사유는 띄어쓰기 포함 8자 안이다(배지 옆 한 줄)', () => {
    for (const label of [...Object.values(FAILURE_SHORT_LABELS), '기타 오류']) {
      expect([...label].length).toBeLessThanOrEqual(8);
    }
  });
});

describe('tableStatusHintOf', () => {
  it('표시 상태가 실패면 짧은 사유와 문장', () => {
    expect(
      tableStatusHintOf({
        status: 'failed',
        desiredState: 'running',
        reason: 'quota_exceeded',
        stopReason: null,
      }),
    ).toEqual({
      kind: 'failure',
      short: '실행 한도 초과',
      text: '동시 실행 한도를 넘었어요. 1분마다 다시 확인해서, 다른 workspace를 중지해 자리가 나면 자동으로 시작해요.',
    });
  });

  it('실패의 모르는 사유는 "기타 오류"와 공통 문장', () => {
    expect(
      tableStatusHintOf({
        status: 'failed',
        desiredState: 'stopped',
        reason: null,
        stopReason: 'idle',
      }),
    ).toEqual({
      kind: 'failure',
      short: '기타 오류',
      text: '알 수 없는 이유로 실패했어요.',
    });
  });

  it.each<[WorkspaceStatus, DesiredState]>([
    ['stopped', 'stopped'],
    ['running', 'stopped'],
  ])('유휴 자동 중지(%s, desired %s)면 idle', (status, desiredState) => {
    expect(
      tableStatusHintOf({
        status,
        desiredState,
        reason: null,
        stopReason: 'idle',
      }),
    ).toEqual({ kind: 'idle' });
  });

  it.each<[WorkspaceStatus, DesiredState, 'idle' | 'user' | null]>([
    ['stopped', 'stopped', 'user'],
    ['running', 'running', null],
    ['pending', 'running', null],
    ['deleting', 'stopped', 'idle'],
  ])('그 밖(%s, desired %s, %s)은 null', (status, desiredState, stopReason) => {
    expect(
      tableStatusHintOf({ status, desiredState, reason: null, stopReason }),
    ).toBeNull();
  });
});

describe('nextPollDelayMs', () => {
  it('빈 목록은 30초', () => {
    expect(nextPollDelayMs([])).toBe(SLOW_POLL_MS);
  });

  it('바뀌는 중인 항목이 하나라도 있으면 5초', () => {
    expect(
      nextPollDelayMs([ws('running', 'running'), ws('stopped', 'running')]),
    ).toBe(FAST_POLL_MS);
  });

  it('실행 중·중지됨·실패·알 수 없음만 있으면 30초', () => {
    expect(
      nextPollDelayMs([
        ws('running', 'running'),
        ws('stopped', 'stopped'),
        ws('failed', 'running'),
        ws('unknown', 'running'),
      ]),
    ).toBe(SLOW_POLL_MS);
  });

  it('값은 5초와 30초', () => {
    expect([FAST_POLL_MS, SLOW_POLL_MS]).toEqual([5_000, 30_000]);
  });
});
