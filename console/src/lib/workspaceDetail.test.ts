import { describe, expect, it } from 'vitest';
import type {
  DesiredState,
  Workspace,
  WorkspaceSizeOption,
  WorkspaceStatus,
} from '../types/workspace';
import {
  deletedNameFromState,
  toDetailView,
  workspaceDetailPath,
  workspaceMenuCurrent,
} from './workspaceDetail';

function ws(
  status: WorkspaceStatus,
  desiredState: DesiredState = 'running',
  overrides: Partial<Workspace> = {},
): Workspace {
  return {
    name: 'lab1',
    type: 'notebook',
    size: 'small',
    desiredState,
    status,
    reason: null,
    stopReason: null,
    url: 'http://lab.example/',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

const small: WorkspaceSizeOption = {
  size: 'small',
  cpuMillicores: 500,
  memoryBytes: 1024 ** 3,
  storageBytes: 5 * 1024 ** 3,
  pricePerHour: 100,
};
const sizes = new Map([['small', small]]);
const prices = new Map([['small', 100]]);

describe('toDetailView', () => {
  it('실행 중: 로고·사양(숫자와 단위)·요금·동작·복사', () => {
    const view = toDetailView({
      ws: ws('running'),
      prices,
      sizes,
      busy: false,
      copyingToken: false,
    });
    expect(view).toMatchObject({
      name: 'lab1',
      type: 'notebook',
      logo: 'jupyter',
      size: 'small',
      status: 'running',
      failureText: null,
      failureShort: null,
      idleStopped: false,
      price: { kind: 'perHour', price: 100 },
      spec: {
        cpu: { value: '0.5', unit: 'vCPU' },
        memory: { value: '1', unit: 'GiB' },
        storage: { value: '5', unit: 'GiB' },
      },
      url: 'http://lab.example/',
      canCopyUrl: true,
      canCopyToken: true,
    });
    expect(view.actions.primary).toEqual({
      action: 'open',
      availability: 'enabled',
    });
  });

  it('크기 목록을 모르거나 size가 없으면 사양과 요금을 비운다', () => {
    expect(
      toDetailView({
        ws: ws('running'),
        prices: null,
        sizes: null,
        busy: false,
        copyingToken: false,
      }),
    ).toMatchObject({ spec: null, price: { kind: 'none' } });
    expect(
      toDetailView({
        ws: ws('running', 'running', { size: 'huge' }),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      }).spec,
    ).toBeNull();
  });

  it('유형 단계는 크기 목록 안 순서, 목록을 모르거나 없는 유형이면 null(052)', () => {
    const order = new Map([
      ['small', small],
      ['large', small],
    ]);
    const base = { prices, busy: false, copyingToken: false };
    expect(
      toDetailView({ ...base, ws: ws('running'), sizes: order }).sizeLevel,
    ).toEqual({ filled: 1, total: 2 });
    expect(
      toDetailView({ ...base, ws: ws('running'), sizes: null }).sizeLevel,
    ).toBeNull();
    expect(
      toDetailView({
        ...base,
        ws: ws('running', 'running', { size: 'huge' }),
        sizes: order,
      }).sizeLevel,
    ).toBeNull();
  });

  it('url이 없으면 URL 복사를 끈다', () => {
    const view = toDetailView({
      ws: ws('pending', 'running', { url: null }),
      prices,
      sizes,
      busy: false,
      copyingToken: false,
    });
    expect(view.canCopyUrl).toBe(false);
    expect(view.url).toBeNull();
  });

  it('토큰 복사는 삭제 중·처리 중·복사 중이면 꺼진다', () => {
    const input = { prices, sizes };
    expect(
      toDetailView({
        ...input,
        ws: ws('deleting'),
        busy: false,
        copyingToken: false,
      }).canCopyToken,
    ).toBe(false);
    expect(
      toDetailView({
        ...input,
        ws: ws('running'),
        busy: true,
        copyingToken: false,
      }).canCopyToken,
    ).toBe(false);
    expect(
      toDetailView({
        ...input,
        ws: ws('running'),
        busy: false,
        copyingToken: true,
      }).canCopyToken,
    ).toBe(false);
  });

  it('상태를 모르면(unknown) 토큰 복사는 켜 둔다(SPEC 켜짐 조건은 삭제 중·처리 중만)', () => {
    expect(
      toDetailView({
        ws: ws('unknown'),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      }).canCopyToken,
    ).toBe(true);
  });

  it('중지됨에도 토큰 복사는 켜진다', () => {
    expect(
      toDetailView({
        ws: ws('stopped', 'stopped'),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      }).canCopyToken,
    ).toBe(true);
  });

  it('실패면 사유 문구와 짧은 사유(목록 ⓘ 이름과 같은 말, 053)', () => {
    const view = toDetailView({
      ws: ws('failed', 'running', { reason: 'crash_loop' }),
      prices,
      sizes,
      busy: false,
      copyingToken: false,
    });
    expect(view.failureText).toContain('계속 종료');
    expect(view.failureShort).toBe('계속 종료됨');
  });

  it('모르는 실패 사유는 "기타 오류", 실패가 아니면 짧은 사유 없음(053)', () => {
    const base = { prices, sizes, busy: false, copyingToken: false };
    expect(
      toDetailView({
        ...base,
        ws: ws('failed', 'running', { reason: 'new_code' }),
      }).failureShort,
    ).toBe('기타 오류');
    expect(
      toDetailView({
        ...base,
        ws: ws('stopped', 'stopped', { reason: 'crash_loop' }),
      }).failureShort,
    ).toBeNull();
  });

  it('로고가 없는 타입은 null(053)', () => {
    expect(
      toDetailView({
        ws: ws('running', 'running', { type: 'other' }),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      }).logo,
    ).toBeNull();
  });

  it('유휴로 자동 중지됐으면 idleStopped, 유저가 멈췄으면 아님', () => {
    const view = (stopReason: 'idle' | 'user') =>
      toDetailView({
        ws: ws('stopped', 'stopped', { stopReason }),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      });
    expect(view('idle')).toMatchObject({
      status: 'stopped',
      idleStopped: true,
    });
    expect(view('user').idleStopped).toBe(false);
  });
});

describe('deletedNameFromState', () => {
  it('문자열 deletedWorkspace만 꺼낸다', () => {
    expect(deletedNameFromState({ deletedWorkspace: 'lab1' })).toBe('lab1');
    expect(deletedNameFromState({ deletedWorkspace: '' })).toBeNull();
    expect(deletedNameFromState({ deletedWorkspace: 1 })).toBeNull();
    expect(deletedNameFromState({})).toBeNull();
    expect(deletedNameFromState(null)).toBeNull();
    expect(deletedNameFromState('lab1')).toBeNull();
    expect(deletedNameFromState(undefined)).toBeNull();
  });
});

describe('workspaceMenuCurrent', () => {
  it('목록은 page, 상세는 true, 그 밖은 null', () => {
    expect(workspaceMenuCurrent('/')).toBe('page');
    expect(workspaceMenuCurrent('/workspaces/lab1')).toBe('true');
    expect(workspaceMenuCurrent('/usage')).toBeNull();
    expect(workspaceMenuCurrent('/workspaces')).toBeNull();
  });
});

describe('workspaceDetailPath', () => {
  it('이름을 인코딩한다', () => {
    expect(workspaceDetailPath('lab1')).toBe('/workspaces/lab1');
    expect(workspaceDetailPath('a/b')).toBe('/workspaces/a%2Fb');
  });
});
