import { describe, expect, it } from 'vitest';
import type {
  DesiredState,
  Workspace,
  WorkspaceStatus,
} from '../types/workspace';
import {
  pricesBySize,
  summarizeWorkspaces,
  summaryRunningParts,
} from './workspaceSummary';

function ws(
  name: string,
  status: WorkspaceStatus,
  size = 'small',
  desiredState: DesiredState = 'running',
): Workspace {
  return {
    name,
    type: 'notebook',
    size,
    desiredState,
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

const prices = new Map([
  ['small', 100],
  ['medium', 200],
]);

describe('summarizeWorkspaces', () => {
  it('빈 목록이면 모두 0이다', () => {
    expect(summarizeWorkspaces({ items: [], prices })).toEqual({
      total: 0,
      running: 0,
      pricePerHour: 0,
    });
  });

  it('실행 중이 없으면 요금은 0이다', () => {
    expect(
      summarizeWorkspaces({ items: [ws('a', 'stopped')], prices }),
    ).toEqual({ total: 1, running: 0, pricePerHour: 0 });
  });

  it('실행 중인 것의 단가를 더한다. 중지 중(running + desired stopped)도 넣는다', () => {
    const items = [
      ws('a', 'running', 'small'),
      ws('b', 'running', 'medium', 'stopped'),
    ];
    expect(summarizeWorkspaces({ items, prices })).toEqual({
      total: 2,
      running: 2,
      pricePerHour: 300,
    });
  });

  it('pending·stopped·failed·deleting·unknown은 실행 중이 아니다', () => {
    const items = [
      ws('a', 'pending'),
      ws('b', 'stopped'),
      ws('c', 'failed'),
      ws('d', 'deleting'),
      ws('e', 'unknown'),
    ];
    expect(summarizeWorkspaces({ items, prices })).toMatchObject({
      running: 0,
      pricePerHour: 0,
    });
  });

  it('전체 개수에는 정리 중·알 수 없음도 센다', () => {
    const items = [ws('a', 'deleting'), ws('b', 'unknown'), ws('c', 'running')];
    expect(summarizeWorkspaces({ items, prices }).total).toBe(3);
  });

  it('실행 중인 것 가운데 모르는 크기가 있으면 요금은 null이다', () => {
    const items = [ws('a', 'running', 'small'), ws('b', 'running', 'xlarge')];
    expect(summarizeWorkspaces({ items, prices })).toEqual({
      total: 2,
      running: 2,
      pricePerHour: null,
    });
  });

  it('모르는 크기라도 실행 중이 아니면 요금에 영향이 없다', () => {
    const items = [ws('a', 'running', 'small'), ws('b', 'stopped', 'xlarge')];
    expect(summarizeWorkspaces({ items, prices }).pricePerHour).toBe(100);
  });

  it('단가 목록이 없으면(null) 실행 중이 있을 때만 요금이 null이다', () => {
    expect(
      summarizeWorkspaces({ items: [ws('a', 'running')], prices: null }),
    ).toMatchObject({ running: 1, pricePerHour: null });
    expect(
      summarizeWorkspaces({ items: [ws('a', 'stopped')], prices: null }),
    ).toMatchObject({ running: 0, pricePerHour: 0 });
  });
});

describe('pricesBySize', () => {
  it('크기 이름을 시간당 단가로 잇는다', () => {
    const map = pricesBySize([
      {
        size: 'small',
        cpuMillicores: 500,
        memoryBytes: 1,
        storageBytes: 1,
        pricePerHour: 100,
      },
      {
        size: 'large',
        cpuMillicores: 2000,
        memoryBytes: 1,
        storageBytes: 1,
        pricePerHour: 400,
      },
    ]);
    expect([...map]).toEqual([
      ['small', 100],
      ['large', 400],
    ]);
  });
});

describe('summaryRunningParts', () => {
  it('실행 중이 없으면 과금 중인 것이 없다고 한 조각이다', () => {
    expect(
      summaryRunningParts({ total: 2, running: 0, pricePerHour: 0 }),
    ).toEqual(['과금 중인 workspace 없음']);
  });

  it('실행 중이 있으면 개수와 시간당 합계(쉼표)다', () => {
    expect(
      summaryRunningParts({ total: 3, running: 2, pricePerHour: 1200 }),
    ).toEqual(['실행 중 2개', '시간당 1,200원']);
  });

  it('합계를 모르면 개수만이다', () => {
    expect(
      summaryRunningParts({ total: 1, running: 1, pricePerHour: null }),
    ).toEqual(['실행 중 1개']);
  });
});
