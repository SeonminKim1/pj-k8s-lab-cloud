import { describe, expect, it } from 'vitest';
import type { Quota } from '../types/quota';
import type { WorkspaceSizeOption } from '../types/workspace';
import { capacityBySize, remainingCapacity } from './workspaceCapacity';

const GIB = 1024 ** 3;

function size(
  name: string,
  cpuMillicores: number,
  memoryBytes: number,
): WorkspaceSizeOption {
  return {
    size: name,
    cpuMillicores,
    memoryBytes,
    storageBytes: 5 * GIB,
    pricePerHour: 100,
  };
}

// 백엔드 프리셋(`SIZE_PRESETS`)과 기본 한도(2 vCPU, 4 GiB) 그대로.
const SIZES = [
  size('small', 500, 1 * GIB),
  size('medium', 1000, 2 * GIB),
  size('large', 2000, 4 * GIB),
];

function quota({
  cpuUsed = 0,
  memoryUsed = 0,
  cpuLimit = 2000,
  memoryLimit = 4 * GIB,
  wsUsed = 0,
  wsLimit = 10,
}: {
  cpuUsed?: number;
  memoryUsed?: number;
  cpuLimit?: number;
  memoryLimit?: number;
  wsUsed?: number;
  wsLimit?: number;
} = {}): Quota {
  return {
    workspaces: { used: wsUsed, limit: wsLimit },
    cpuMillicores: { used: cpuUsed, limit: cpuLimit },
    memoryBytes: { used: memoryUsed, limit: memoryLimit },
  };
}

describe('remainingCapacity', () => {
  it('한도에서 사용량을 뺀다', () => {
    expect(
      remainingCapacity(quota({ cpuUsed: 500, memoryUsed: 1 * GIB })),
    ).toEqual({ cpuMillicores: 1500, memoryBytes: 3 * GIB });
  });

  it('사용량이 한도보다 크면 0에서 자른다(한도를 줄인 경우)', () => {
    expect(
      remainingCapacity(quota({ cpuUsed: 3000, memoryUsed: 5 * GIB })),
    ).toEqual({ cpuMillicores: 0, memoryBytes: 0 });
  });
});

describe('capacityBySize', () => {
  it('기본 한도에 small 하나가 실행 중이면 small 3개 · medium 1개 · large 0개다(PRD 완료 기준)', () => {
    const remain = remainingCapacity(
      quota({ cpuUsed: 500, memoryUsed: 1 * GIB }),
    );
    expect(capacityBySize(remain, SIZES)).toEqual([
      { size: 'small', count: 3 },
      { size: 'medium', count: 1 },
      { size: 'large', count: 0 },
    ]);
  });

  it('CPU와 메모리 중 먼저 닿는 쪽으로 센다', () => {
    // CPU로는 small 4개지만 메모리로는 1개.
    expect(
      capacityBySize({ cpuMillicores: 2000, memoryBytes: 1 * GIB }, SIZES),
    ).toEqual([
      { size: 'small', count: 1 },
      { size: 'medium', count: 0 },
      { size: 'large', count: 0 },
    ]);
  });

  it('한도가 0이면 모두 0개다', () => {
    const remain = remainingCapacity(quota({ cpuLimit: 0, memoryLimit: 0 }));
    expect(capacityBySize(remain, SIZES).map((c) => c.count)).toEqual([
      0, 0, 0,
    ]);
  });

  it('요청이 0인 자원은 개수를 막지 않고, 둘 다 0이면 제한 없음(null)이다', () => {
    const remain = { cpuMillicores: 1000, memoryBytes: 0 };
    expect(
      capacityBySize(remain, [size('cpuOnly', 500, 0), size('free', 0, 0)]),
    ).toEqual([
      { size: 'cpuOnly', count: 2 },
      { size: 'free', count: null },
    ]);
  });

  it('크기 목록 순서를 지킨다', () => {
    const reversed = [...SIZES].reverse();
    expect(
      capacityBySize(
        { cpuMillicores: 2000, memoryBytes: 4 * GIB },
        reversed,
      ).map((c) => c.size),
    ).toEqual(['large', 'medium', 'small']);
  });
});
