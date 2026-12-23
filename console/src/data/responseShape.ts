import { AppError, ErrorCode } from '../errors/AppError';

/*
 * 응답 좁히기 도우미. repository가 서버 응답(`unknown`)을 `types/`의 모델로 바꿀 때 쓴다.
 * 계약과 다르면 모두 `UNKNOWN_ERROR`를 던진다(부분만 그리지 않는다).
 */

/** 계약 위반 응답의 에러. */
export function unknownResponse(): AppError {
  return new AppError(ErrorCode.UNKNOWN_ERROR);
}

/** 배열이 아닌 객체만 받는다. */
export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw unknownResponse();
  }
  return value as Record<string, unknown>;
}

/** 배열만 받는다. */
export function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw unknownResponse();
  return value;
}

/** 문자열만 받는다. */
export function requireString(value: unknown): string {
  if (typeof value !== 'string') throw unknownResponse();
  return value;
}

/** 필드가 없으면(undefined) 계약 위반이다. null은 허용한다. */
export function requireNullableString(value: unknown): string | null {
  if (value === null) return null;
  return requireString(value);
}

/** 0 이상의 안전한 정수(사양·단가·쿼터). 소수·음수·문자열·2^53 이상은 계약 위반이다. */
export function requireCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw unknownResponse();
  }
  return value;
}
