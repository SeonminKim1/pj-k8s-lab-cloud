import type { Quota, QuotaItem } from '../types/quota';
import { requestJson } from './apiClient';
import { asRecord, requireCount } from './responseShape';

function toItem(value: unknown): QuotaItem {
  const item = asRecord(value);
  return { used: requireCount(item.used), limit: requireCount(item.limit) };
}

export type GetQuotaRequest = {
  token: string;
  signal?: AbortSignal;
};

/**
 * 내 쿼터(`GET /quota`). 세 항목 중 하나라도 계약과 다르면 전체를 `UNKNOWN_ERROR`로 본다
 * (SPEC "응답 검사"). 모르는 필드는 무시한다. 400 `tenant_not_ready` 등 에러 변환은 `requestJson`이 한다.
 */
export async function getQuota({
  token,
  signal,
}: GetQuotaRequest): Promise<Quota> {
  const body = asRecord(
    await requestJson({ method: 'GET', path: '/quota', token, signal }),
  );
  return {
    workspaces: toItem(body.workspaces),
    cpuMillicores: toItem(body.cpu_millicores),
    memoryBytes: toItem(body.memory_bytes),
  };
}
