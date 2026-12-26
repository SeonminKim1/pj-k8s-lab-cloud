import { describe, expect, it } from 'vitest';
import type { Quota, QuotaState } from '../types/quota';
import type { WorkspaceSizeOption } from '../types/workspace';
import {
  PRICING_FAILED_TEXT,
  PRICING_NOT_READY_TEXT,
  pricingView,
} from './pricing';
import {
  CAPACITY_FULL_TEXT,
  CAPACITY_NO_LIMIT_TEXT,
} from './workspaceCapacity';

const GIB = 1024 ** 3;

const sizes: WorkspaceSizeOption[] = [
  {
    size: 'small',
    cpuMillicores: 500,
    memoryBytes: GIB,
    storageBytes: 5 * GIB,
    pricePerHour: 100,
  },
  {
    size: 'large',
    cpuMillicores: 2000,
    memoryBytes: 4 * GIB,
    storageBytes: 20 * GIB,
    pricePerHour: 1200,
  },
];

function ready(quota: Partial<Quota>): QuotaState {
  return {
    status: 'ready',
    quota: {
      workspaces: { used: 1, limit: 10 },
      cpuMillicores: { used: 0, limit: 2000 },
      memoryBytes: { used: 0, limit: 4 * GIB },
      ...quota,
    },
  };
}

describe('pricingView', () => {
  it('행은 API 순서이고 사양·시간당 요금·단계를 글자로 둔다', () => {
    const { rows } = pricingView({ sizes, quota: { status: 'loading' } });
    expect(rows).toEqual([
      {
        size: 'small',
        level: { filled: 1, total: 2 },
        cpu: '0.5 vCPU',
        memory: '1 GiB',
        storage: '5 GiB',
        pricePerHour: '100원',
        more: '—',
      },
      {
        size: 'large',
        level: { filled: 2, total: 2 },
        cpu: '2 vCPU',
        memory: '4 GiB',
        storage: '20 GiB',
        pricePerHour: '1,200원',
        more: '—',
      },
    ]);
  });

  it('쿼터가 있으면 남은 한도로 크기마다 더 실행할 수 있는 개수', () => {
    const view = pricingView({
      sizes,
      quota: ready({
        cpuMillicores: { used: 500, limit: 2000 },
        memoryBytes: { used: GIB, limit: 4 * GIB },
      }),
    });
    expect(view.rows.map((row) => row.more)).toEqual(['3개', '0개']);
    expect(view.note).toBeNull();
  });

  it('요청이 0인 크기는 "제한 없음"', () => {
    const free: WorkspaceSizeOption = {
      ...sizes[0],
      size: 'free',
      cpuMillicores: 0,
      memoryBytes: 0,
    };
    const view = pricingView({ sizes: [free], quota: ready({}) });
    expect(view.rows[0].more).toBe('제한 없음');
  });

  it.each([
    ['loading', null],
    ['notReady', PRICING_NOT_READY_TEXT],
    ['failed', PRICING_FAILED_TEXT],
  ] as const)('쿼터가 %s이면 개수는 "—", 한 줄은 %s', (status, note) => {
    const view = pricingView({ sizes, quota: { status } });
    expect(view.rows.map((row) => row.more)).toEqual(['—', '—']);
    expect(view.note).toBe(note);
  });

  it('모두 0개이고 쓰는 것이 있으면 중지 안내', () => {
    const view = pricingView({
      sizes,
      quota: ready({ cpuMillicores: { used: 2000, limit: 2000 } }),
    });
    expect(view.rows.map((row) => row.more)).toEqual(['0개', '0개']);
    expect(view.note).toBe(CAPACITY_FULL_TEXT);
  });

  it('모두 0개이고 쓰는 것이 없으면(한도 0) 한도 없음 안내', () => {
    const view = pricingView({
      sizes,
      quota: ready({
        cpuMillicores: { used: 0, limit: 0 },
        memoryBytes: { used: 0, limit: 0 },
      }),
    });
    expect(view.note).toBe(CAPACITY_NO_LIMIT_TEXT);
  });

  it('빈 크기 목록은 "모두 0개"로 보지 않는다', () => {
    expect(pricingView({ sizes: [], quota: ready({}) })).toEqual({
      rows: [],
      note: null,
    });
  });
});
