import { describe, expect, it } from 'vitest';
import type { UsageWorkspace } from '../types/usage';
import { selectMonthUsage } from './monthUsageSelection';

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

  it('만든 날은 한국 날짜로 센다(UTC 날짜와 무관)', () => {
    // UTC 12-09 23:30 = 한국 12-10 08:30. 12-09에 시작한 항목은 지운 같은 이름이다.
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-09', '2026-12-10')],
        name: 'lab1',
        createdAt: new Date('2026-12-09T23:30:00.000Z'),
      }),
    ).toEqual({ kind: 'none' });
    // UTC 12-09 14:30 = 한국 12-09 23:30. 12-09 항목을 고른다.
    expect(
      selectMonthUsage({
        workspaces: [usage('lab1', '2026-12-09', '2026-12-10')],
        name: 'lab1',
        createdAt: new Date('2026-12-09T14:30:00.000Z'),
      }),
    ).toMatchObject({ kind: 'one' });
  });
});
