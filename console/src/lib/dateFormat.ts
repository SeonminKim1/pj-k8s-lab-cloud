function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 실행 환경 시간대의 `YYYY-MM-DD HH:mm`. */
export function formatLocalDateTime(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  );
}
