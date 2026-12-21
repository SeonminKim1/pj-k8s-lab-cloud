import { AppError, ErrorCode } from '../errors/AppError';
import type {
  DesiredState,
  Workspace,
  WorkspaceDetail,
  WorkspaceSizeList,
  WorkspaceSizeOption,
  WorkspaceStatus,
} from '../types/workspace';
import { requestJson } from './apiClient';

const KNOWN_STATUSES: ReadonlySet<string> = new Set<WorkspaceStatus>([
  'pending',
  'running',
  'stopped',
  'failed',
  'deleting',
]);
const KNOWN_DESIRED_STATES: ReadonlySet<string> = new Set<DesiredState>([
  'running',
  'stopped',
]);

function unknownResponse(): AppError {
  return new AppError(ErrorCode.UNKNOWN_ERROR);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw unknownResponse();
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown): string {
  if (typeof value !== 'string') throw unknownResponse();
  return value;
}

/** 필드가 없으면(undefined) 계약 위반이다. null은 허용한다. */
function requireNullableString(value: unknown): string | null {
  if (value === null) return null;
  return requireString(value);
}

/**
 * 응답 항목 하나를 좁힌다. 필드가 없거나 타입이 다르면 `UNKNOWN_ERROR`, `status`·`desired_state`가
 * 모르는 문자열이면 그 항목만 `'unknown'`으로 둔다(서버가 상태를 더해도 목록은 보인다).
 */
function toWorkspace(value: unknown): Workspace {
  const item = asRecord(value);
  const status = requireString(item.status);
  const desiredState = requireString(item.desired_state);
  const createdAt = new Date(requireString(item.created_at));
  if (Number.isNaN(createdAt.getTime())) throw unknownResponse();
  return {
    name: requireString(item.name),
    type: requireString(item.type),
    size: requireString(item.size),
    desiredState: KNOWN_DESIRED_STATES.has(desiredState)
      ? (desiredState as DesiredState)
      : 'unknown',
    status: KNOWN_STATUSES.has(status)
      ? (status as WorkspaceStatus)
      : 'unknown',
    reason: requireNullableString(item.reason),
    url: requireNullableString(item.url),
    createdAt,
  };
}

/** 0 이상의 정수(사양·단가). 소수·음수·문자열은 계약 위반이다. */
function requireCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw unknownResponse();
  }
  return value;
}

function toSizeOption(value: unknown): WorkspaceSizeOption {
  const item = asRecord(value);
  return {
    size: requireString(item.size),
    cpuMillicores: requireCount(item.cpu_millicores),
    memoryBytes: requireCount(item.memory_bytes),
    storageBytes: requireCount(item.storage_bytes),
    pricePerHour: requireCount(item.price_per_hour),
  };
}

/** 한 workspace에 대한 요청. 이름과 토큰이 둘 다 문자열이라 순서 실수를 막으려고 객체로 받는다. */
export type WorkspaceRequest = {
  name: string;
  token: string;
  signal?: AbortSignal;
};

function workspacePath(name: string): string {
  return `/workspaces/${encodeURIComponent(name)}`;
}

/** 자기 workspace 목록(서버 순서 그대로: 최신순). */
export async function listWorkspaces(
  token: string,
  signal?: AbortSignal,
): Promise<Workspace[]> {
  const body = asRecord(
    await requestJson({ method: 'GET', path: '/workspaces', token, signal }),
  );
  if (!Array.isArray(body.items)) throw unknownResponse();
  return body.items.map(toWorkspace);
}

/** 상세(노트북 토큰 포함). 토큰은 호출한 쪽의 지역 변수로만 다룬다. */
export async function getWorkspace({
  name,
  token,
  signal,
}: WorkspaceRequest): Promise<WorkspaceDetail> {
  const body = asRecord(
    await requestJson({
      method: 'GET',
      path: workspacePath(name),
      token,
      signal,
    }),
  );
  const notebookToken = requireNullableString(body.token);
  // 빈 문자열은 null(준비 중)과 다른 계약 위반이다(`{url}lab?token=`으로 열리지 않게).
  if (notebookToken === '') throw unknownResponse();
  return { ...toWorkspace(body), token: notebookToken };
}

/** 중지 요청. 응답 본문은 쓰지 않는다(화면은 목록을 다시 읽어 그린다). */
export async function stopWorkspace({
  name,
  token,
  signal,
}: WorkspaceRequest): Promise<void> {
  await requestJson({
    method: 'POST',
    path: `${workspacePath(name)}/stop`,
    token,
    signal,
    readBody: false,
  });
}

/** 시작 요청. 응답 본문은 쓰지 않는다. */
export async function startWorkspace({
  name,
  token,
  signal,
}: WorkspaceRequest): Promise<void> {
  await requestJson({
    method: 'POST',
    path: `${workspacePath(name)}/start`,
    token,
    signal,
    readBody: false,
  });
}

/** 삭제 요청(204). */
export async function deleteWorkspace({
  name,
  token,
  signal,
}: WorkspaceRequest): Promise<void> {
  await requestJson({
    method: 'DELETE',
    path: workspacePath(name),
    token,
    signal,
    readBody: false,
  });
}

/**
 * 크기 프리셋 목록(서버 순서 그대로: 작은 것부터). `items`가 비었거나, 같은 `size`가 두 번
 * 나오거나, `default_size`가 `items`에 없으면 고를 수 없으므로 `UNKNOWN_ERROR`다.
 */
export async function listWorkspaceSizes({
  token,
  signal,
}: {
  token: string;
  signal?: AbortSignal;
}): Promise<WorkspaceSizeList> {
  const body = asRecord(
    await requestJson({
      method: 'GET',
      path: '/workspace-sizes',
      token,
      signal,
    }),
  );
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw unknownResponse();
  }
  const items = body.items.map(toSizeOption);
  if (new Set(items.map((option) => option.size)).size !== items.length) {
    throw unknownResponse();
  }
  const defaultSize = requireString(body.default_size);
  if (!items.some((option) => option.size === defaultSize)) {
    throw unknownResponse();
  }
  return { items, defaultSize };
}

/** 생성 요청. 이름과 크기가 둘 다 문자열이라 순서 실수를 막으려고 객체로 받는다. */
export type CreateWorkspaceRequest = {
  name: string;
  size: string;
  token: string;
  signal?: AbortSignal;
};

/**
 * notebook workspace 생성(201). 타입은 지금 `notebook` 하나라 고정한다. 응답 본문은 쓰지 않는다
 * (화면은 목록을 다시 읽어 그린다. 본문을 읽다 끊겨도 만들어진 것은 성공이다).
 */
export async function createWorkspace({
  name,
  size,
  token,
  signal,
}: CreateWorkspaceRequest): Promise<void> {
  await requestJson({
    method: 'POST',
    path: '/workspaces',
    body: { name, type: 'notebook', size },
    token,
    signal,
    readBody: false,
  });
}
