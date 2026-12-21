import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { WorkspaceSizeOption } from '../types/workspace';
import {
  alertOf,
  canSubmit,
  findNameError,
  initialWorkspaceCreateState,
  isNameError,
  isResultUnknown,
  workspaceCreateReducer as reduce,
  type WorkspaceCreateState,
} from './workspaceCreateReducer';

function option(size: string): WorkspaceSizeOption {
  return {
    size,
    cpuMillicores: 500,
    memoryBytes: 1024 ** 3,
    storageBytes: 5 * 1024 ** 3,
    pricePerHour: 100,
  };
}

const options = [option('small'), option('medium'), option('large')];

function ready(): WorkspaceCreateState {
  return reduce(initialWorkspaceCreateState, {
    type: 'sizesLoaded',
    options,
    defaultSize: 'small',
  });
}

function submitting(name = 'lab1'): WorkspaceCreateState {
  return reduce(reduce(ready(), { type: 'editName', name }), {
    type: 'submit',
  });
}

describe('findNameError', () => {
  it.each(['', ' ', '\t \n'])('빈 값·공백뿐 %j → 이름 필요', (name) => {
    expect(findNameError(name)).toBe(ErrorCode.WORKSPACE_NAME_REQUIRED);
  });

  it.each(['lab1', 'Lab 1', ' lab1 ', '1-'])(
    '형식은 보지 않는다 %j → 통과',
    (name) => {
      expect(findNameError(name)).toBeNull();
    },
  );
});

describe('isNameError', () => {
  it.each([
    ErrorCode.WORKSPACE_NAME_REQUIRED,
    ErrorCode.WORKSPACE_INVALID_NAME,
    ErrorCode.WORKSPACE_NAME_DUPLICATED,
    ErrorCode.WORKSPACE_NAME_DELETING,
  ])('$code는 이름 칸', (detail) => {
    expect(isNameError(detail.code)).toBe(true);
  });

  it.each([
    ErrorCode.WORKSPACE_LIMIT_EXCEEDED,
    ErrorCode.TENANT_NOT_READY,
    ErrorCode.NETWORK_ERROR,
    ErrorCode.UNKNOWN_ERROR,
  ])('$code는 대화상자', (detail) => {
    expect(isNameError(detail.code)).toBe(false);
  });
});

describe('isResultUnknown', () => {
  it.each([ErrorCode.NETWORK_ERROR, ErrorCode.UNKNOWN_ERROR])(
    '$code는 결과를 모른다',
    (detail) => {
      expect(isResultUnknown(detail.code)).toBe(true);
    },
  );

  it.each([
    ErrorCode.WORKSPACE_INVALID_NAME,
    ErrorCode.WORKSPACE_NAME_DUPLICATED,
    ErrorCode.WORKSPACE_NAME_DELETING,
    ErrorCode.WORKSPACE_LIMIT_EXCEEDED,
    ErrorCode.TENANT_NOT_READY,
    ErrorCode.AUTH_INVALID_TOKEN,
    ErrorCode.INVALID_PARAMETER,
  ])('서버가 거절한 $code는 결과를 안다', (detail) => {
    expect(isResultUnknown(detail.code)).toBe(false);
  });
});

describe('크기 불러오기', () => {
  it('처음은 빈 이름, 불러오는 중, 제출 불가, 이름 칸 초점 요청', () => {
    expect(initialWorkspaceCreateState).toMatchObject({
      name: '',
      sizes: { status: 'loading' },
      submitting: false,
      focusNameSeq: 1,
    });
    expect(canSubmit(initialWorkspaceCreateState)).toBe(false);
    expect(alertOf(initialWorkspaceCreateState)).toBeNull();
  });

  it('성공하면 처음 선택은 기본 크기', () => {
    expect(ready().sizes).toEqual({
      status: 'ready',
      options,
      selected: 'small',
    });
    expect(canSubmit(ready())).toBe(true);
  });

  it('실패하면 알림 문구가 되고 제출할 수 없다', () => {
    const state = reduce(initialWorkspaceCreateState, {
      type: 'sizesFailed',
      error: ErrorCode.NETWORK_ERROR,
    });
    expect(alertOf(state)).toBe(ErrorCode.NETWORK_ERROR);
    expect(canSubmit(state)).toBe(false);
    expect(reduce(state, { type: 'submit' })).toBe(state);
  });

  it('실패와 다시 시도 사이에도 이름이 남는다', () => {
    let state = reduce(initialWorkspaceCreateState, {
      type: 'editName',
      name: 'lab1',
    });
    state = reduce(state, {
      type: 'sizesFailed',
      error: ErrorCode.UNKNOWN_ERROR,
    });
    state = reduce(state, { type: 'sizesLoading' });
    expect(state.name).toBe('lab1');
    expect(alertOf(state)).toBeNull();
    state = reduce(state, {
      type: 'sizesLoaded',
      options,
      defaultSize: 'medium',
    });
    expect(state).toMatchObject({
      name: 'lab1',
      sizes: { selected: 'medium' },
    });
  });

  it('불러오는 중에는 제출·검증 결과를 무시한다', () => {
    const state = initialWorkspaceCreateState;
    expect(reduce(state, { type: 'submit' })).toBe(state);
    expect(
      reduce(state, {
        type: 'nameInvalid',
        error: ErrorCode.WORKSPACE_NAME_REQUIRED,
      }),
    ).toBe(state);
  });
});

describe('입력', () => {
  it('크기를 고른다. 목록에 없는 크기는 무시한다', () => {
    const state = reduce(ready(), { type: 'selectSize', size: 'large' });
    expect(state.sizes).toMatchObject({ selected: 'large' });
    expect(reduce(state, { type: 'selectSize', size: 'huge' })).toBe(state);
  });

  it('크기가 준비되지 않았으면 고르기를 무시한다', () => {
    const state = initialWorkspaceCreateState;
    expect(reduce(state, { type: 'selectSize', size: 'small' })).toBe(state);
  });

  it('이름을 고치면 이름 칸 에러만 지운다', () => {
    const before = {
      ...ready(),
      nameError: ErrorCode.WORKSPACE_NAME_DUPLICATED,
      formError: ErrorCode.TENANT_NOT_READY,
    };
    expect(reduce(before, { type: 'editName', name: 'lab2' })).toMatchObject({
      name: 'lab2',
      nameError: null,
      formError: ErrorCode.TENANT_NOT_READY,
    });
  });
});

describe('제출', () => {
  it('콘솔 검증 실패: 이름 칸 에러와 초점 요청, 대화상자 에러 지움', () => {
    const before = { ...ready(), formError: ErrorCode.TENANT_NOT_READY };
    const state = reduce(before, {
      type: 'nameInvalid',
      error: ErrorCode.WORKSPACE_NAME_REQUIRED,
    });
    expect(state).toMatchObject({
      nameError: ErrorCode.WORKSPACE_NAME_REQUIRED,
      formError: null,
      submitting: false,
      focusNameSeq: before.focusNameSeq + 1,
    });
  });

  it('제출하면 에러를 지우고 처리 중', () => {
    const before = {
      ...ready(),
      nameError: ErrorCode.WORKSPACE_NAME_DUPLICATED,
      formError: ErrorCode.TENANT_NOT_READY,
    };
    expect(reduce(before, { type: 'submit' })).toMatchObject({
      nameError: null,
      formError: null,
      submitting: true,
    });
  });

  it('처리 중에는 고치기·고르기·제출을 무시한다', () => {
    const state = submitting();
    expect(reduce(state, { type: 'editName', name: 'x' })).toBe(state);
    expect(reduce(state, { type: 'selectSize', size: 'large' })).toBe(state);
    expect(reduce(state, { type: 'submit' })).toBe(state);
    expect(canSubmit(state)).toBe(false);
  });

  it.each([
    ErrorCode.WORKSPACE_INVALID_NAME,
    ErrorCode.WORKSPACE_NAME_DUPLICATED,
    ErrorCode.WORKSPACE_NAME_DELETING,
  ])('이름에 관한 서버 에러 $code는 이름 칸에, 초점 요청', (error) => {
    const before = submitting();
    const state = reduce(before, { type: 'failed', error });
    expect(state).toMatchObject({
      submitting: false,
      nameError: error,
      formError: null,
      name: 'lab1',
      focusNameSeq: before.focusNameSeq + 1,
    });
  });

  it.each([
    ErrorCode.WORKSPACE_LIMIT_EXCEEDED,
    ErrorCode.TENANT_NOT_READY,
    ErrorCode.NETWORK_ERROR,
    ErrorCode.UNKNOWN_ERROR,
  ])('그 밖의 에러 $code는 대화상자에, 초점은 그대로, 입력 유지', (error) => {
    const before = submitting();
    const state = reduce(before, { type: 'failed', error });
    expect(state).toMatchObject({
      submitting: false,
      nameError: null,
      formError: error,
      name: 'lab1',
      sizes: { selected: 'small' },
      focusNameSeq: before.focusNameSeq,
    });
    expect(alertOf(state)).toBe(error);
  });

  it('성공하면 처리 중을 푼다', () => {
    expect(reduce(submitting(), { type: 'succeeded' }).submitting).toBe(false);
  });
});
