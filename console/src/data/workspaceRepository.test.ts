import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { requestJson } from './apiClient';
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspace,
  listWorkspaceSizes,
  listWorkspaces,
  startWorkspace,
  stopWorkspace,
} from './workspaceRepository';
import {
  createWorkspaceRequestExample,
  failedWorkspaceResponseExample,
  idleStoppedWorkspaceResponseExample,
  workspaceDetailResponseExample,
  workspaceResponseExample,
  workspaceSizeExample,
  workspaceSizeListResponseExample,
} from '../test/apiExamples';

vi.mock('./apiClient', () => ({ requestJson: vi.fn() }));

const requestMock = vi.mocked(requestJson);

const item = workspaceResponseExample();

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
        stopReason: null,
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
      items: [failedWorkspaceResponseExample()],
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

  it('유휴 중지 예시의 stop_reason idle을 옮긴다', async () => {
    requestMock.mockResolvedValue({
      items: [idleStoppedWorkspaceResponseExample()],
    });
    const [ws] = await listWorkspaces('tok');
    expect(ws).toMatchObject({
      desiredState: 'stopped',
      status: 'stopped',
      stopReason: 'idle',
    });
  });

  it.each([
    ['idle', 'idle'],
    ['user', 'user'],
    [null, null],
    ['scheduled', null],
    ['', null],
  ])('stop_reason %j는 %j', async (stopReason, expected) => {
    requestMock.mockResolvedValue({
      items: [{ ...item, stop_reason: stopReason }],
    });
    const [ws] = await listWorkspaces('tok');
    expect(ws.stopReason).toBe(expected);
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
    ['stop_reason 없음', { items: [withoutField('stop_reason')] }],
    ['stop_reason 숫자', { items: [{ ...item, stop_reason: 1 }] }],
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
  it('상세도 stop_reason을 같은 규칙으로 좁힌다', async () => {
    requestMock.mockResolvedValue({
      ...workspaceDetailResponseExample(),
      ...idleStoppedWorkspaceResponseExample(),
    });
    await expect(
      getWorkspace({ name: 'stats-lab', token: 'tok' }),
    ).resolves.toMatchObject({ stopReason: 'idle', token: 'nb-token' });
  });

  it('이름을 인코딩해 상세를 부르고 토큰을 더한다', async () => {
    requestMock.mockResolvedValue(workspaceDetailResponseExample());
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

const sizeItem = workspaceSizeExample();

describe('listWorkspaceSizes', () => {
  it('토큰을 실어 부르고 항목을 순서대로 좁힌다', async () => {
    requestMock.mockResolvedValue(workspaceSizeListResponseExample());
    const signal = new AbortController().signal;
    await expect(listWorkspaceSizes({ token: 'tok', signal })).resolves.toEqual(
      {
        items: [
          {
            size: 'small',
            cpuMillicores: 500,
            memoryBytes: 1073741824,
            storageBytes: 5368709120,
            pricePerHour: 100,
          },
          {
            size: 'medium',
            cpuMillicores: 500,
            memoryBytes: 1073741824,
            storageBytes: 5368709120,
            pricePerHour: 200,
          },
        ],
        defaultSize: 'small',
      },
    );
    expect(requestMock).toHaveBeenCalledWith({
      method: 'GET',
      path: '/workspace-sizes',
      token: 'tok',
      signal,
    });
  });

  it('모르는 크기 이름도 그대로 옮긴다', async () => {
    requestMock.mockResolvedValue({
      items: [{ ...sizeItem, size: 'gpu-small' }],
      default_size: 'gpu-small',
    });
    const list = await listWorkspaceSizes({ token: 'tok' });
    expect(list.items[0]?.size).toBe('gpu-small');
  });

  it('0은 받는다(무료 크기 같은 경계)', async () => {
    requestMock.mockResolvedValue({
      items: [{ ...sizeItem, price_per_hour: 0 }],
      default_size: 'small',
    });
    const list = await listWorkspaceSizes({ token: 'tok' });
    expect(list.items[0]?.pricePerHour).toBe(0);
  });

  it.each([
    ['본문이 객체가 아님', []],
    ['items 없음', { default_size: 'small' }],
    ['items가 빔', { items: [], default_size: 'small' }],
    ['size 중복', { items: [sizeItem, sizeItem], default_size: 'small' }],
    ['default_size 없음', { items: [sizeItem] }],
    [
      'default_size가 items에 없음',
      { items: [sizeItem], default_size: 'large' },
    ],
    [
      'size가 문자열이 아님',
      { items: [{ ...sizeItem, size: 1 }], default_size: 'small' },
    ],
    [
      '정수가 아님',
      { items: [{ ...sizeItem, cpu_millicores: 0.5 }], default_size: 'small' },
    ],
    [
      '음수',
      { items: [{ ...sizeItem, memory_bytes: -1 }], default_size: 'small' },
    ],
    [
      '숫자 문자열',
      {
        items: [{ ...sizeItem, price_per_hour: '100' }],
        default_size: 'small',
      },
    ],
    [
      '필드 누락',
      {
        items: [{ size: 'small', cpu_millicores: 500 }],
        default_size: 'small',
      },
    ],
  ])('%s면 UNKNOWN_ERROR', async (_label, body) => {
    requestMock.mockResolvedValue(body);
    await expectUnknown(listWorkspaceSizes({ token: 'tok' }));
  });
});

describe('createWorkspace', () => {
  it('notebook 타입으로 보내고 본문은 읽지 않는다', async () => {
    requestMock.mockResolvedValue(undefined);
    const signal = new AbortController().signal;
    const { name, size } = createWorkspaceRequestExample();
    await expect(
      createWorkspace({ name, size, token: 'tok', signal }),
    ).resolves.toBeUndefined();
    expect(requestMock).toHaveBeenCalledWith({
      method: 'POST',
      path: '/workspaces',
      body: createWorkspaceRequestExample(),
      token: 'tok',
      signal,
      readBody: false,
    });
  });

  it('입력한 이름을 고치지 않고 보낸다', async () => {
    requestMock.mockResolvedValue(undefined);
    await createWorkspace({ name: ' Lab1 ', size: 'small', token: 'tok' });
    expect(requestMock.mock.calls[0]?.[0]).toMatchObject({
      body: { name: ' Lab1 ' },
    });
  });

  it('서버 에러를 그대로 올린다', async () => {
    const error = new AppError(ErrorCode.WORKSPACE_NAME_DUPLICATED);
    requestMock.mockRejectedValue(error);
    await expect(
      createWorkspace({ name: 'lab1', size: 'small', token: 'tok' }),
    ).rejects.toBe(error);
  });
});
