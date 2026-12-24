import { describe, expect, it } from 'vitest';
import type { UsageWorkspace } from '../types/usage';
import type {
  DesiredState,
  Workspace,
  WorkspaceSizeOption,
  WorkspaceStatus,
} from '../types/workspace';
import {
  deletedNameFromState,
  selectMonthUsage,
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
  it('실행 중: 사양·요금·동작·복사', () => {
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
      size: 'small',
      status: 'running',
      failureText: null,
      idleStopped: false,
      price: { kind: 'perHour', price: 100 },
      spec: { cpu: '0.5 vCPU', memory: '1 GiB', storage: '5 GiB' },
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

  it('실패면 사유 문구', () => {
    expect(
      toDetailView({
        ws: ws('failed', 'running', { reason: 'crash_loop' }),
        prices,
        sizes,
        busy: false,
        copyingToken: false,
      }).failureText,
    ).toContain('계속 종료');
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

function usage(
  name: string,
  firstDate: string,
  lastDate: string,
  amount = '10.00',
): UsageWorkspace {
  return { name, firstDate, lastDate, usageMs: 60_000, amount };
}

describe('selectMonthUsage', () => {
  const createdAt = new Date('2026-12-10T05:00:00.000Z');

  it('항목이 없으면 none', () => {
    expect(
      selectMonthUsage({ workspaces: [], name: 'lab1', createdAt }),
    ).toEqual({ kind: 'none' });
  });

  it('이름이 같고 first_date가 만든 날 이후인 항목 하나', () => {
    expect(
      selectMonthUsage({
        workspaces: [
          usage('other', '2026-12-10', '2026-12-12'),
          usage('lab1', '2026-12-10', '2026-12-12', '12.30'),
        ],
        name: 'lab1',
        createdAt,
      }),
    ).toEqual({ kind: 'one', usageMs: 60_000, amount: '12.30' });
  });

  it('first_date가 만든 날보다 이르면 지운 것이라 뺀다', () => {
    expect(
      selectMonthUsage({
        workspaces: [
          usage('lab1', '2026-12-01', '2026-12-10', '99.00'),
          usage('lab1', '2026-12-10', '2026-12-11', '1.00'),
        ],
        name: 'lab1',
        createdAt,
      }),
    ).toEqual({ kind: 'one', usageMs: 60_000, amount: '1.00' });
  });

  it('같은 날 지우고 다시 만들어 둘 다 그날 썼으면 ambiguous', () => {
    expect(
      selectMonthUsage({
        workspaces: [
          usage('lab1', '2026-12-10', '2026-12-10'),
          usage('lab1', '2026-12-10', '2026-12-11'),
        ],
        name: 'lab1',
        createdAt,
      }),
    ).toEqual({ kind: 'ambiguous' });
  });

  it('받아들이는 경우: 지운 것이 만든 날 하루만 썼고 새 것은 사용이 없으면 그 항목을 고른다', () => {
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-10', '2026-12-10', '3.00')],
        name: 'lab1',
        createdAt,
      }),
    ).toMatchObject({ kind: 'one', amount: '3.00' });
  });

  it('지난 달에 만든 workspace는 이번 달 항목을 고른다', () => {
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-01', '2026-12-20', '5.00')],
        name: 'lab1',
        createdAt: new Date('2026-11-03T00:00:00.000Z'),
      }),
    ).toMatchObject({ kind: 'one', amount: '5.00' });
  });

  it('만든 날은 UTC로 센다(로컬 자정 전후와 무관)', () => {
    // UTC 12-09 23:30 = KST 12-10 08:30. UTC 날짜 12-09이므로 12-09 항목도 고른다.
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-09', '2026-12-10')],
        name: 'lab1',
        createdAt: new Date('2026-12-09T23:30:00.000Z'),
      }),
    ).toMatchObject({ kind: 'one' });
    // UTC 12-10 00:10 생성이면 12-09에 시작한 항목은 지운 것이다.
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-09', '2026-12-10')],
        name: 'lab1',
        createdAt: new Date('2026-12-10T00:10:00.000Z'),
      }),
    ).toEqual({ kind: 'none' });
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
