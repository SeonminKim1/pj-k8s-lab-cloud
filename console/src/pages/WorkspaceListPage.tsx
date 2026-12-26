import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Button } from '../components/Button';
import { FormAlert } from '../components/FormAlert';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { RefreshIndicator } from '../components/RefreshIndicator';
import { WorkspaceDeleteDialog } from '../components/WorkspaceDeleteDialog';
import { WorkspaceFilterBar } from '../components/WorkspaceFilterBar';
import { WorkspaceListNotice } from '../components/WorkspaceListNotice';
import { WorkspaceTable } from '../components/WorkspaceTable';
import { ErrorCode } from '../errors/AppError';
import { useWorkspaceTable } from '../hooks/useWorkspaceTable';
import { WorkspaceCreatePage } from './WorkspaceCreatePage';
import styles from './WorkspaceListPage.module.css';

/** workspace 목록 화면(`/`). 판단은 lib·hook이 하고 여기서는 결과를 그린다. */
export function WorkspaceListPage(): ReactElement {
  const view = useWorkspaceTable();
  const { list, filter, titleRef } = view;
  const { state, retry, reload, stop, start, open, notifyCreated } = list;

  // 만들기 대화상자. 열려 있는 동안만 마운트한다(닫으면 처음 상태, 요청 정리).
  const [creating, setCreating] = useState(false);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const wasCreatingRef = useRef(false);
  // 닫은 뒤 만들기 버튼에 초점을 준다. 대화상자가 DOM에서 빠진 뒤라(inert가 풀림) 초점이 들어간다.
  // 브라우저의 자동 복귀는 Safari와 DOM 제거에서 일어나지 않는다(022 SPEC "초점은 직접 옮긴다").
  useEffect(() => {
    if (wasCreatingRef.current && !creating) {
      createButtonRef.current?.focus();
    }
    wasCreatingRef.current = creating;
  }, [creating]);
  // Esc 반복에서 두 번 불릴 수 있어 멱등이다.
  const closeCreate = (): void => setCreating(false);
  const handleCreated = (name: string): void => {
    setCreating(false);
    reload();
    notifyCreated(name);
  };

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 제목으로 옮겨 탭 순서를 잃지 않게 한다.
  const handleRetry = (): void => {
    titleRef.current?.focus();
    retry();
  };

  const ready = state.load === 'ready';
  const hasItems = ready && state.items.length > 0;

  return (
    <section className={styles.page} aria-labelledby="workspace-list-title">
      <PageHeader
        breadcrumb={[{ label: 'Workspace' }]}
        title="Workspace"
        titleId="workspace-list-title"
        titleRef={titleRef}
        actions={
          // 목록을 모르는 채 만들면 결과를 보일 곳이 없어, 처음 불러오기가 성공한 뒤에만 보인다.
          ready ? (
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

      {/* 갱신 실패 안내. 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). 동작 결과는 토스트다. */}
      <NoticeBar
        message={
          state.refreshFailed
            ? ErrorCode.WORKSPACE_REFRESH_FAILED.message
            : null
        }
      />

      {/* 안내 띠(049): 처음 불러온 뒤에만. 목록이 있으면 조건 줄 위, 빈 목록이면 빈 목록 안내 위. */}
      {ready && <WorkspaceListNotice />}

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

      {/* 빈 목록은 할 일 하나를 그 자리에 둔다(ui-design.md "빈 목록"). 주 버튼은 머리의 만들기 하나다. */}
      {ready && state.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.text}>
            아직 workspace가 없어요. 만들면 브라우저에서 바로 JupyterLab을 열 수
            있어요.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCreating(true)}
          >
            workspace 만들기
          </Button>
        </div>
      )}

      {hasItems && (
        <>
          <WorkspaceFilterBar
            query={filter.filter.query}
            status={filter.filter.status}
            onQueryChange={filter.setQuery}
            onStatusChange={filter.setStatus}
            size={filter.filter.size}
            sizeOptions={view.sizeOptions}
            onSizeChange={filter.setSize}
            total={view.total}
            shown={view.rows.length}
            showCount={view.filtered}
            onClear={view.clearFilter}
            searchInputRef={view.searchInputRef}
            trailing={
              <RefreshIndicator
                seconds={view.refresh.seconds}
                nextRefresh={view.refresh.nextRefresh}
              />
            }
          />
          {view.rows.length === 0 ? (
            <div className={styles.empty}>
              {/* 조건 지우기는 조건 줄에 있다(040 SPEC "조건 줄"). */}
              <p className={styles.text}>조건에 맞는 workspace가 없어요.</p>
            </div>
          ) : (
            <div onFocus={view.onTableFocus} onBlur={view.onTableBlur}>
              <WorkspaceTable
                rows={view.rows}
                sort={filter.sort}
                usageColumnLabel={view.usageColumnLabel}
                onSortChange={filter.toggleSort}
                // await 없이 부른다: 빈 탭을 클릭 핸들러 안에서 동기로 열어야 한다.
                onOpen={open}
                onStart={start}
                onStop={stop}
                onDeleteRequest={view.requestDelete}
                registerName={view.registerName}
                registerMenu={view.registerMenu}
              />
            </div>
          )}
        </>
      )}

      {view.deleteTarget !== null && (
        <WorkspaceDeleteDialog
          // 대상이 바뀌면 입력을 처음부터 받는다.
          key={view.deleteTarget.name}
          name={view.deleteTarget.name}
          size={view.deleteTarget.size}
          canDelete={view.deleteTarget.canDelete}
          onConfirm={view.confirmDelete}
          onClose={view.cancelDelete}
        />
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
