/**
 * 화면의 시각·날짜·달을 정하는 시간대(048 SPEC "시간대"). 콘솔에서 유일한 정의다(`CLAUDE.md` "시각").
 * 백엔드의 일 집계·사용량의 달과 같은 경계다. 브라우저 시간대와 고정 +9시간은 쓰지 않는다.
 */
export const KOREA_TIME_ZONE = 'Asia/Seoul';

/** 한국 시간의 연·월(1~12)·일·시(0~23)·분. */
export type KoreaParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

// 포맷 객체는 만들기 비싸 모듈에서 한 번만 만든다. `en-US` + 숫자 형식이라 부분 값이 모두 아라비아 숫자다.
const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: KOREA_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

/** 시각을 한국 시간의 연·월·일·시·분으로 나눈다. */
export function koreaParts(date: Date): KoreaParts {
  const values: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of partsFormat.formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? Number.NaN,
    month: values.month ?? Number.NaN,
    day: values.day ?? Number.NaN,
    // 일부 엔진은 `h23`에서도 자정을 24로 준다. 하루 안의 시로 맞춘다.
    hour: (values.hour ?? Number.NaN) % 24,
    minute: values.minute ?? Number.NaN,
  };
}
