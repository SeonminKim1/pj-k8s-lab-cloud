import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Button } from '../components/Button';
import { FormAlert } from '../components/FormAlert';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { ErrorCode } from '../errors/AppError';
import {
  deleteConfirmMessage,
  useWorkspaceList,
} from '../hooks/useWorkspaceList';
import { formatLocalDateTime } from '../lib/dateFormat';
import {
  availableActions,
  failureTextOf,
  toDisplayStatus,
} from '../lib/workspaceStatus';
import { WorkspaceCreatePage } from './WorkspaceCreatePage';
import styles from './WorkspaceListPage.module.css';

/** workspace 목록 화면(`/`). 판단은 lib·hook이 하고 여기서는 결과를 그린다. */
export function WorkspaceListPage(): ReactElement {
  const { state, retry, reload, stop, start, remove, open } =
    useWorkspaceList();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // 만들기 대화상자. 열려 있는 동안만 마운트한다(닫으면 처음 상태, 요청 정리).
  const [creating, setCreating] = useState(false);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const wasCreatingRef = useRef(false);
  // 닫은 뒤 만들기 버튼에 초점을 준다. 대화상자가 DOM에서 빠진 뒤라(inert가 풀림) 초점이 들어간다.
  // 브라우저의 자동 복귀는 Safari와 DOM 제거에서 일어나지 않는다(SPEC "초점은 직접 옮긴다").
  useEffect(() => {
    if (wasCreatingRef.current && !creating) {
      createButtonRef.current?.focus();
    }
    wasCreatingRef.current = creating;
  }, [creating]);
  // Esc 반복에서 두 번 불릴 수 있어 멱등이다.
  const closeCreate = (): void => setCreating(false);
  const handleCreated = (): void => {
    setCreating(false);
    reload();
  };

  // 초점이 들어 있던 카드가 목록에서 사라지면(삭제) 초점이 페이지 처음으로 사라진다. 그때만 목록
  // 제목으로 옮겨 키보드·화면 읽기 사용자가 위치를 잃지 않게 한다. 마우스 사용자의 스크롤을
  // 건드리지 않도록 스크롤하지 않는다.
  const focusedCardRef = useRef<string | null>(null);
  useEffect(() => {
    const focused = focusedCardRef.current;
    if (focused === null || state.items.some((ws) => ws.name === focused)) {
      return;
    }
    focusedCardRef.current = null;
    if (document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [state.items]);

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 제목으로 옮겨 탭 순서를 잃지 않게 한다.
  const handleRetry = (): void => {
    titleRef.current?.focus();
    retry();
  };

  return (
    <section className={styles.page} aria-labelledby="workspace-list-title">
      <PageHeader
        breadcrumb={[{ label: 'Workspace' }]}
        title="Workspace"
        titleId="workspace-list-title"
        titleRef={titleRef}
        actions={
          // 목록을 모르는 채 만들면 결과를 보일 곳이 없어, 처음 불러오기가 성공한 뒤에만 보인다.
          state.load === 'ready' ? (
            <Button
              ref={createButtonRef}
              variant="primary"
              onClick={() => setCreating(true)}
            >
              만들기
            </Button>
          ) : undefined
        }
      />

      {/* 알림 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
      <NoticeBar
        message={
          state.refreshFailed
            ? ErrorCode.WORKSPACE_REFRESH_FAILED.message
            : null
        }
      />

      {state.load === 'loading' && <p className={styles.text}>불러오는 중…</p>}

      {state.load === 'failed' && (
        <div>
          <FormAlert
            tone="error"
            message={(state.loadError ?? ErrorCode.UNKNOWN_ERROR).message}
          />
          <Button onClick={handleRetry} aria-label="목록 다시 시도">
            다시 시도
          </Button>
        </div>
      )}

      {state.load === 'ready' && state.items.length === 0 && (
        <p className={styles.text}>
          아직 workspace가 없어요. 만들기로 첫 workspace를 만들어 보세요.
        </p>
      )}

      {state.load === 'ready' && state.items.length > 0 && (
        <ul className={styles.list}>
          {state.items.map((ws) => {
            const status = toDisplayStatus(ws);
            return (
              <li
                key={ws.name}
                onFocus={() => {
                  focusedCardRef.current = ws.name;
                }}
                onBlur={(event) => {
                  // 카드 밖으로 나가면 지운다. 다른 요소가 없어도(빈 곳 클릭) 카드가 아직 화면에 있으면
                  // 유저가 떠난 것이다. 카드가 지워지며 잃는 초점은 남겨 둔다.
                  const next = event.relatedTarget;
                  const left =
                    next === null
                      ? event.currentTarget.isConnected
                      : !event.currentTarget.contains(next);
                  if (left) focusedCardRef.current = null;
                }}
              >
                <WorkspaceCard
                  name={ws.name}
                  size={ws.size}
                  status={status}
                  failureText={failureTextOf(ws)}
                  createdAtText={formatLocalDateTime(ws.createdAt)}
                  actions={availableActions(ws, state.busy.includes(ws.name))}
                  // await 없이 부른다: 빈 탭을 클릭 핸들러 안에서 동기로 열어야 한다.
                  onOpen={() => open(ws.name)}
                  onStop={() => stop(ws.name)}
                  onStart={() => start(ws.name)}
                  // 임시: T9에서 삭제 모달로 바뀐다. hook의 remove는 확인 없이 요청한다.
                  onDelete={() =>
                    window.confirm(deleteConfirmMessage(ws.name)) &&
                    remove(ws.name)
                  }
                />
              </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <WorkspaceCreatePage
          onClose={closeCreate}
          onCreated={handleCreated}
          onResultUnknown={reload}
        />
      )}
    </section>
  );
}
