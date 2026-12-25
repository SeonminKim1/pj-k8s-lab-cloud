import { useEffect, useState } from 'react';

/** 다시 읽는 간격. 상대 시각의 가장 작은 단위가 분이다(041 PLAN "지금 시각은 hook 하나가 1분마다 준다"). */
export const MINUTE_CLOCK_INTERVAL_MS = 60_000;

/**
 * 지금 시각(ms). 마운트 때 읽고 1분마다 다시 읽는다. 목록 표의 만든 시각 칸("N분 전")이 폴링과 상관없이 바뀌게 한다.
 * 글자는 최대 1분 늦게 바뀐다(받아들인다).
 */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MINUTE_CLOCK_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}
