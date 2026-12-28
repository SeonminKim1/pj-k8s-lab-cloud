import type { ReactElement } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import {
  formatAxisAmount,
  formatDayOfMonth,
  formatDayTooltip,
} from '../lib/usageFormat';
import type { UsageDay } from '../types/usage';
import styles from './UsageDailyChart.module.css';

export type UsageDailyChartProps = {
  /** 그 달의 모든 날짜(1일부터). 그대로 가로축이 된다. */
  days: readonly UsageDay[];
};

/** 차트 한 점. 막대 높이(`height`)만 숫자이고 표시에는 쓰지 않는다. */
type ChartPoint = { date: string; height: number };

/** 053: 220 → 160px(1440×900에서 workspace별 합계 머리까지 보이게). */
const CHART_HEIGHT = 160;

/**
 * 일별 금액 막대 차트. 막대 높이는 `Number(amount)`이고 표시용으로만 쓴다(018 넘김 규칙).
 * 툴팁·눈금 문구는 lib 형식 함수로 만든다. 같은 값은 날짜별 값 표가 전하므로 차트는 화면 읽기
 * 도구에서 숨기고 초점도 들어가지 않게 한다(`accessibilityLayer` 끔).
 * 색은 props로 주지 않고 `UsageDailyChart.module.css`가 recharts의 class로 칠한다(디자인 값 한 곳).
 */
export function UsageDailyChart({ days }: UsageDailyChartProps): ReactElement {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const points: ChartPoint[] = days.map((day) => ({
    date: day.date,
    height: Number(day.amount),
  }));

  function renderTooltip({
    active,
    label,
  }: TooltipContentProps): ReactElement | null {
    const day = typeof label === 'string' ? byDate.get(label) : undefined;
    if (!active || day === undefined) return null;
    return <div className={styles.tooltip}>{formatDayTooltip(day)}</div>;
  }

  return (
    <div className={styles.chart} aria-hidden="true">
      <ResponsiveContainer
        width="100%"
        height={CHART_HEIGHT}
        initialDimension={{ width: 320, height: CHART_HEIGHT }}
      >
        <BarChart
          data={points}
          accessibilityLayer={false}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDayOfMonth}
            interval="preserveStartEnd"
            minTickGap={8}
            tickLine={false}
            fontSize={12}
          />
          <YAxis
            tickFormatter={formatAxisAmount}
            allowDecimals
            width={64}
            tickLine={false}
            axisLine={false}
            fontSize={12}
          />
          <Tooltip content={renderTooltip} isAnimationActive={false} />
          <Bar dataKey="height" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
