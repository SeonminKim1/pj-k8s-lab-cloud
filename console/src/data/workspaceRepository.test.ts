import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { requestJson } from './apiClient';
import {
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  startWorkspace,
  stopWorkspace,
} from './workspaceRepository';

vi.mock('./apiClient', () => ({ requestJson: vi.fn() }));

const requestMock = vi.mocked(requestJson);

const item = {
  name: 'ml-practice',
  type: 'notebook',
  size: 'small',
  desired_state: 'running',
  status: 'running',
  reason: null,
  url: 'http://w1.127.0.0.1.sslip.io:8080/',
  created_at: '2026-12-17T09:30:00.000Z',
};

beforeEach(() => {
  requestMock.mockReset();
});

async function expectUnknown(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await expect(promise).rejects.toMatchObject({
    code: ErrorCode.UNKNOWN_ERROR.code,
  });
}

describe('listWorkspaces', () => {
  it('토큰을 실어 목록을 부르고 항목을 좁힌다', async () => {
    requestMock.mockResolvedValue({ items: [item] });
    const signal = new AbortController().signal;
    await expect(listWorkspaces('tok', signal)).resolves.toEqual([
      {
        name: 'ml-practice',
        type: 'notebook',
        size: 'small',
        desiredState: 'running',
        status: 'running',
        reason: null,
        url: 'http://w1.127.0.0.1.sslip.io:8080/',
        createdAt: new Date('2026-12-17T09:30:00.000Z'),
      },
    ]);
    expect(requestMock).toHaveBeenCalledWith({
      method: 'GET',
      path: '/workspaces',
      token: 'tok',
      signal,
    });
  });

  it('빈 목록', async () => {
    requestMock.mockResolvedValue({ items: [] });
    await expect(listWorkspaces('tok')).resolves.toEqual([]);
  });

  it('실패 사유와 url null을 그대로 옮긴다', async () => {
    requestMock.mockResolvedValue({
      items: [
        { ...item, status: 'failed', reason: 'quota_exceeded', url: null },
      ],
    });
    const [ws] = await listWorkspaces('tok');
    expect(ws).toMatchObject({
      status: 'failed',
      reason: 'quota_exceeded',
      url: null,
    });
  });

  it.each(['pending', 'running', 'stopped', 'failed', 'deleting'])(
    'status %s는 그대로 둔다',
    async (status) => {
      requestMock.mockResolvedValue({ items: [{ ...item, status }] });
      const [ws] = await listWorkspaces('tok');
      expect(ws.status).toBe(status);
    },
  );

  it('모르는 status·desired_state는 그 항목만 unknown', async () => {
    requestMock.mockResolvedValue({
      items: [
        { ...item, name: 'a', status: 'hibernating', desired_state: 'paused' },
        { ...item, name: 'b' },
      ],
    });
    const [a, b] = await listWorkspaces('tok');
    expect(a).toMatchObject({ status: 'unknown', desiredState: 'unknown' });
    expect(b).toMatchObject({ status: 'running', desiredState: 'running' });
  });

  const withoutField = (field: keyof typeof item): Record<string, unknown> => {
    const copy: Record<string, unknown> = { ...item };
    delete copy[field];
    return copy;
  };

  it.each([
    ['본문 없음', undefined],
    ['본문이 배열', [item]],
    ['items 없음', {}],
    ['items가 객체', { items: item }],
    ['항목이 null', { items: [null] }],
    ['name 없음', { items: [withoutField('name')] }],
    ['type 없음', { items: [withoutField('type')] }],
    ['size 숫자', { items: [{ ...item, size: 1 }] }],
    ['status 없음', { items: [withoutField('status')] }],
    ['desired_state null', { items: [{ ...item, desired_state: null }] }],
    ['reason 없음', { items: [withoutField('reason')] }],
    ['url 숫자', { items: [{ ...item, url: 8080 }] }],
    ['created_at 없음', { items: [withoutField('created_at')] }],
    ['created_at 날짜 아님', { items: [{ ...item, created_at: 'yesterday' }] }],
  ])('%s이면 UNKNOWN_ERROR', async (_, body) => {
    requestMock.mockResolvedValue(body);
    await expectUnknown(listWorkspaces('tok'));
  });

  it('에러는 그대로 넘긴다', async () => {
    const error = new AppError(ErrorCode.NETWORK_ERROR);
    requestMock.mockRejectedValue(error);
    await expect(listWorkspaces('tok')).rejects.toBe(error);
  });
});

describe('getWorkspace', () => {
  it('이름을 인코딩해 상세를 부르고 토큰을 더한다', async () => {
    requestMock.mockResolvedValue({ ...item, token: 'nb-token' });
    await expect(
      getWorkspace({ name: 'a/b?c', token: 'tok' }),
    ).resolves.toMatchObject({
      name: 'ml-practice',
      status: 'running',
      token: 'nb-token',
    });
    expect(requestMock).toHaveBeenCalledWith({
      method: 'GET',
      path: '/workspaces/a%2Fb%3Fc',
      token: 'tok',
      signal: undefined,
    });
  });

  it('token null을 그대로 옮긴다', async () => {
    requestMock.mockResolvedValue({ ...item, token: null });
    const detail = await getWorkspace({ name: 'ml-practice', token: 'tok' });
    expect(detail.token).toBeNull();
  });

  it.each([
    ['token 없음', { ...item }],
    ['token 숫자', { ...item, token: 1 }],
    ['token 빈 문자열', { ...item, token: '' }],
    ['created_at 날짜 아님', { ...item, token: 't', created_at: '' }],
  ])('%s이면 UNKNOWN_ERROR', async (_, body) => {
    requestMock.mockResolvedValue(body);
    await expectUnknown(getWorkspace({ name: 'ml-practice', token: 'tok' }));
  });
});

describe('중지·시작·삭제', () => {
  it.each([
    ['stop', stopWorkspace, 'POST', '/workspaces/a%2Fb/stop'],
    ['start', startWorkspace, 'POST', '/workspaces/a%2Fb/start'],
    ['delete', deleteWorkspace, 'DELETE', '/workspaces/a%2Fb'],
  ] as const)(
    '%s: 메서드·경로, 본문을 읽지 않는다',
    async (_, call, method, path) => {
      requestMock.mockResolvedValue(undefined);
      const signal = new AbortController().signal;
      await expect(
        call({ name: 'a/b', token: 'tok', signal }),
      ).resolves.toBeUndefined();
      expect(requestMock).toHaveBeenCalledWith({
        method,
        path,
        token: 'tok',
        signal,
        readBody: false,
      });
    },
  );

  it('에러는 그대로 넘긴다', async () => {
    const error = new AppError(ErrorCode.WORKSPACE_NOT_FOUND);
    requestMock.mockRejectedValue(error);
    await expect(stopWorkspace({ name: 'a', token: 'tok' })).rejects.toBe(
      error,
    );
  });
});
