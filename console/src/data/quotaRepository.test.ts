import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { requestJson } from './apiClient';
import { getQuota } from './quotaRepository';

vi.mock('./apiClient', () => ({ requestJson: vi.fn() }));

const requestMock = vi.mocked(requestJson);

const GIB = 1024 ** 3;

function body(): Record<string, Record<string, unknown>> {
  return {
    workspaces: { used: 3, limit: 10 },
    cpu_millicores: { used: 1500, limit: 2000 },
    memory_bytes: { used: 3 * GIB, limit: 4 * GIB },
  };
}

beforeEach(() => {
  requestMock.mockReset();
});

async function expectUnknown(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await expect(promise).rejects.toMatchObject({
    code: ErrorCode.UNKNOWN_ERROR.code,
  });
}

describe('getQuota 요청', () => {
  it('GET /quota에 토큰·signal을 넘긴다', async () => {
    requestMock.mockResolvedValue(body());
    const signal = new AbortController().signal;
    await getQuota({ token: 'tok', signal });
    expect(requestMock).toHaveBeenCalledWith({
      method: 'GET',
      path: '/quota',
      token: 'tok',
      signal,
    });
  });

  it('세 항목을 camelCase로 바꾼다', async () => {
    requestMock.mockResolvedValue(body());
    await expect(getQuota({ token: 'tok' })).resolves.toEqual({
      workspaces: { used: 3, limit: 10 },
      cpuMillicores: { used: 1500, limit: 2000 },
      memoryBytes: { used: 3 * GIB, limit: 4 * GIB },
    });
  });

  it('used가 limit보다 커도, 0이어도 그대로 받는다', async () => {
    requestMock.mockResolvedValue({
      ...body(),
      workspaces: { used: 12, limit: 10 },
      cpu_millicores: { used: 0, limit: 0 },
    });
    const quota = await getQuota({ token: 'tok' });
    expect(quota.workspaces).toEqual({ used: 12, limit: 10 });
    expect(quota.cpuMillicores).toEqual({ used: 0, limit: 0 });
  });

  it('모르는 필드는 무시한다', async () => {
    requestMock.mockResolvedValue({
      ...body(),
      storage_bytes: { used: 1, limit: 2 },
      workspaces: { used: 3, limit: 10, note: 'x' },
    });
    const quota = await getQuota({ token: 'tok' });
    expect(Object.keys(quota)).toEqual([
      'workspaces',
      'cpuMillicores',
      'memoryBytes',
    ]);
    expect(quota.workspaces).toEqual({ used: 3, limit: 10 });
  });

  it('requestJson의 에러(tenant_not_ready 등)를 그대로 던진다', async () => {
    const error = new AppError(ErrorCode.TENANT_NOT_READY);
    requestMock.mockRejectedValue(error);
    await expect(getQuota({ token: 'tok' })).rejects.toBe(error);
  });
});

describe('getQuota 응답 검사', () => {
  it.each([
    ['본문이 객체가 아님', []],
    ['본문이 null', null],
    ['항목 누락', { ...body(), memory_bytes: undefined }],
    ['항목이 객체가 아님', { ...body(), workspaces: 3 }],
    ['used 누락', { ...body(), workspaces: { limit: 10 } }],
    ['limit 누락', { ...body(), cpu_millicores: { used: 1 } }],
    ['음수', { ...body(), workspaces: { used: -1, limit: 10 } }],
    ['소수', { ...body(), cpu_millicores: { used: 1.5, limit: 2000 } }],
    ['문자열', { ...body(), memory_bytes: { used: '1', limit: 2 } }],
    ['2^53 이상', { ...body(), memory_bytes: { used: 0, limit: 2 ** 53 } }],
    ['NaN', { ...body(), workspaces: { used: Number.NaN, limit: 10 } }],
  ])('%s이면 UNKNOWN_ERROR', async (_label, response) => {
    requestMock.mockResolvedValue(response);
    await expectUnknown(getQuota({ token: 'tok' }));
  });
});
