import { useRef, type ReactElement } from 'react';
import { FormAlert } from '../components/FormAlert';
import { NoticeBar } from '../components/NoticeBar';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { ErrorCode } from '../errors/AppError';
import { useWorkspaceList } from '../hooks/useWorkspaceList';
import { formatLocalDateTime } from '../lib/dateFormat';
import {
  availableActions,
  failureTextOf,
  toDisplayStatus,
} from '../lib/workspaceStatus';
import styles from './WorkspaceListPage.module.css';

/** workspace 목록 화면(`/`). 판단은 lib·hook이 하고 여기서는 결과를 그린다. */
export function WorkspaceListPage(): ReactElement {
  const { state, retry, dismissNotice, stop, start, remove, open } =
    useWorkspaceList();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 제목으로 옮겨 탭 순서를 잃지 않게 한다.
  const handleRetry = (): void => {
    titleRef.current?.focus();
    retry();
  };

  return (
    <section className={styles.page} aria-labelledby="workspace-list-title">
      <h1
        id="workspace-list-title"
        ref={titleRef}
        tabIndex={-1}
        className={styles.title}
      >
        내 workspace
      </h1>

      {/* 알림 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
      <NoticeBar
        message={
          state.refreshFailed
            ? ErrorCode.WORKSPACE_REFRESH_FAILED.message
            : null
        }
      />
      <NoticeBar
        message={state.notice?.message ?? null}
        onDismiss={dismissNotice}
      />

      {state.load === 'loading' && <p className={styles.text}>불러오는 중…</p>}

      {state.load === 'failed' && (
        <div>
          <FormAlert
            tone="error"
            message={(state.loadError ?? ErrorCode.UNKNOWN_ERROR).message}
          />
          <button
            type="button"
            className={styles.retry}
            onClick={handleRetry}
            aria-label="목록 다시 시도"
          >
            다시 시도
          </button>
        </div>
      )}

      {state.load === 'ready' && state.items.length === 0 && (
        <p className={styles.text}>아직 workspace가 없어요.</p>
      )}

      {state.load === 'ready' && state.items.length > 0 && (
        <ul className={styles.list}>
          {state.items.map((ws) => {
            const status = toDisplayStatus(ws);
            return (
              <li key={ws.name}>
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
                  onDelete={() => remove(ws.name)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
