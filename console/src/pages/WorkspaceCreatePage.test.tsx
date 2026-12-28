import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_NAME_HINT } from '../components/WorkspaceCreateDialog';
import { ErrorCode } from '../errors/AppError';
import {
  useWorkspaceCreate,
  type WorkspaceCreateHandle,
} from '../hooks/useWorkspaceCreate';
import {
  initialWorkspaceCreateState,
  type WorkspaceCreateState,
} from '../lib/workspaceCreateReducer';
import type { WorkspaceSizeOption } from '../types/workspace';
import { WorkspaceCreatePage } from './WorkspaceCreatePage';

vi.mock('../hooks/useWorkspaceCreate', () => ({
  useWorkspaceCreate: vi.fn(),
}));
const useWorkspaceCreateMock = vi.mocked(useWorkspaceCreate);

const GIB = 1024 ** 3;
const options: WorkspaceSizeOption[] = [
  {
    size: 'small',
    cpuMillicores: 500,
    memoryBytes: GIB,
    storageBytes: 5 * GIB,
    pricePerHour: 100,
  },
  {
    size: 'large',
    cpuMillicores: 2000,
    memoryBytes: 4 * GIB,
    storageBytes: 20 * GIB,
    pricePerHour: 1200,
  },
];
const ready: WorkspaceCreateState['sizes'] = {
  status: 'ready',
  options,
  selected: 'large',
};

const props = {
  onClose: vi.fn(),
  onCreated: vi.fn(),
  onResultUnknown: vi.fn(),
};

function renderPage(
  patch: Partial<WorkspaceCreateState> = {},
): WorkspaceCreateHandle {
  const handle: WorkspaceCreateHandle = {
    state: { ...initialWorkspaceCreateState, ...patch },
    nameRef: createRef<HTMLInputElement>(),
    editName: vi.fn(),
    selectSize: vi.fn(),
    submit: vi.fn(),
    retrySizes: vi.fn(),
  };
  useWorkspaceCreateMock.mockReturnValue(handle);
  render(<WorkspaceCreatePage {...props} />);
  return handle;
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: 'workspace 만들기' });
}
function nameInput(): HTMLElement {
  return screen.getByRole('textbox', { name: '이름' });
}
function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: /^만들기$|^만드는 중…$/ });
}
function alertText(): string {
  return screen.getByRole('status').textContent ?? '';
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('열기', () => {
  it('모달로 열리고 콜백을 hook에 넘긴다', () => {
    renderPage();
    expect(dialog()).toHaveAttribute('open');
    expect(useWorkspaceCreateMock).toHaveBeenCalledWith({
      onCreated: props.onCreated,
      onResultUnknown: props.onResultUnknown,
    });
  });

  it('이름 칸에 hook의 ref가 붙는다(초점은 hook이 준다)', () => {
    const handle = renderPage();
    expect(handle.nameRef.current).toBe(nameInput());
  });

  it('이름 칸: 안내, 모바일 입력 설정, maxLength 없음', () => {
    renderPage();
    const input = nameInput();
    expect(input).toHaveAccessibleDescription(WORKSPACE_NAME_HINT);
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'none');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).not.toHaveAttribute('maxlength');
  });
});

describe('크기', () => {
  it('불러오는 중: 문구, 만들기 잠금', () => {
    renderPage();
    expect(within(dialog()).getByText('불러오는 중…')).toBeInTheDocument();
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(submitButton()).toHaveTextContent('만들기');
    expect(alertText()).toBe('');
  });

  it('실패: 알림 문구, 크기 다시 시도, 만들기 잠금', async () => {
    const handle = renderPage({
      sizes: { status: 'failed', error: ErrorCode.NETWORK_ERROR },
    });
    expect(alertText()).toBe(ErrorCode.NETWORK_ERROR.message);
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(
      screen.getByRole('button', { name: '인스턴스 유형 다시 시도' }),
    );
    expect(handle.retrySizes).toHaveBeenCalled();
  });

  it('선택지: 서버 순서, 사양·가격이 이름에 함께 읽힌다, 고른 크기, 과금 안내', () => {
    renderPage({ sizes: ready });
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(
      screen.getByRole('radio', {
        name: 'small 0.5 vCPU · 메모리 1 GiB · 디스크 5 GiB 시간당 100원',
      }),
    ).not.toBeChecked();
    expect(
      screen.getByRole('radio', {
        name: 'large 2 vCPU · 메모리 4 GiB · 디스크 20 GiB 시간당 1,200원',
      }),
    ).toBeChecked();
    expect(
      screen.getByRole('group', { name: '인스턴스 유형' }),
    ).toBeInTheDocument();
    // 요금 안내: 머리 아래 세 줄 목록(044).
    const note = screen.getByText('요금 안내').parentElement as HTMLElement;
    expect(
      within(note)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      '가격은 지금 기준이에요.',
      '실행 중인 시간만큼 초 단위로 과금돼요.',
      '디스크는 과금하지 않아요.',
    ]);
    expect(submitButton()).toHaveAttribute('aria-disabled', 'false');
  });

  it('고르면 hook에 올린다', async () => {
    const handle = renderPage({ sizes: ready });
    await userEvent.click(screen.getByRole('radio', { name: /^small/ }));
    expect(handle.selectSize).toHaveBeenCalledWith('small');
  });
});

describe('입력과 제출', () => {
  it('이름 입력을 hook에 올린다', async () => {
    const handle = renderPage({ sizes: ready });
    await userEvent.type(nameInput(), 'a');
    expect(handle.editName).toHaveBeenCalledWith('a');
  });

  it('만들기 버튼과 Enter로 제출한다', async () => {
    const handle = renderPage({ sizes: ready, name: 'lab1' });
    await userEvent.click(submitButton());
    await userEvent.type(nameInput(), '{Enter}');
    expect(handle.submit).toHaveBeenCalledTimes(2);
  });

  it('크기 준비 전에는 만들기를 눌러도 제출하지 않는다', async () => {
    const handle = renderPage();
    await userEvent.click(submitButton());
    expect(handle.submit).not.toHaveBeenCalled();
  });

  it('만드는 중: 문구, 이름 readOnly, 라디오·버튼 aria-disabled, 다시 눌러도 제출 없음', async () => {
    const handle = renderPage({ sizes: ready, name: 'lab1', submitting: true });
    expect(submitButton()).toHaveTextContent('만드는 중…');
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(nameInput()).toHaveAttribute('readonly');
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toHaveAttribute('aria-disabled', 'true');
      expect(radio).not.toBeDisabled();
    }
    await userEvent.click(submitButton());
    expect(handle.submit).not.toHaveBeenCalled();
  });

  it('처리 중에 라디오를 눌러도 선택은 hook 상태 그대로다', async () => {
    renderPage({ sizes: ready, submitting: true });
    await userEvent.click(screen.getByRole('radio', { name: /^small/ }));
    expect(screen.getByRole('radio', { name: /^large/ })).toBeChecked();
  });
});

describe('에러 위치', () => {
  it('이름 칸 에러는 이름 칸에 이어 읽히고, 알림 영역은 비어 있다', () => {
    renderPage({
      sizes: ready,
      nameError: ErrorCode.WORKSPACE_NAME_DUPLICATED,
    });
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput()).toHaveAccessibleDescription(
      `${WORKSPACE_NAME_HINT} ${ErrorCode.WORKSPACE_NAME_DUPLICATED.message}`,
    );
    expect(alertText()).toBe('');
  });

  it('대화상자 에러는 알림 영역에 보이고 이름 칸은 정상', () => {
    renderPage({ sizes: ready, formError: ErrorCode.TENANT_NOT_READY });
    expect(alertText()).toBe(ErrorCode.TENANT_NOT_READY.message);
    expect(nameInput()).toHaveAttribute('aria-invalid', 'false');
  });

  it('알림 영역은 문구가 없어도 항상 있다', () => {
    renderPage({ sizes: ready });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('닫기', () => {
  it.each(['취소', '닫기'])('%s 버튼', async (name) => {
    renderPage({ sizes: ready });
    await userEvent.click(screen.getByRole('button', { name }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('처리 중에도 닫을 수 있다', async () => {
    renderPage({ sizes: ready, submitting: true });
    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc(cancel 이벤트): 브라우저가 닫지 않게 막고 onClose', () => {
    renderPage({ sizes: ready });
    const event = new Event('cancel', { cancelable: true });
    fireEvent(dialog(), event);
    expect(event.defaultPrevented).toBe(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(dialog()).toHaveAttribute('open');
  });

  it('브라우저가 직접 닫으면(close 이벤트) onClose', () => {
    renderPage({ sizes: ready });
    fireEvent(dialog(), new Event('close'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('StrictMode', () => {
  it('effect가 두 번 돌아도 showModal 예외가 나지 않는다', () => {
    useWorkspaceCreateMock.mockReturnValue({
      state: initialWorkspaceCreateState,
      nameRef: createRef<HTMLInputElement>(),
      editName: vi.fn(),
      selectSize: vi.fn(),
      submit: vi.fn(),
      retrySizes: vi.fn(),
    });
    expect(() =>
      render(<WorkspaceCreatePage {...props} />, { reactStrictMode: true }),
    ).not.toThrow();
    expect(dialog()).toHaveAttribute('open');
  });
});
