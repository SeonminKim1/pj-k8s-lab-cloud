import type { ReactElement } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '../components/Button';
import { FormAlert } from '../components/FormAlert';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { WorkspaceAccessPanel } from '../components/WorkspaceAccessPanel';
import { WorkspaceActions } from '../components/WorkspaceActions';
import { WorkspaceDeleteDialog } from '../components/WorkspaceDeleteDialog';
import { WorkspaceMonthUsage } from '../components/WorkspaceMonthUsage';
import { WorkspaceOverview } from '../components/WorkspaceOverview';
import { ErrorCode } from '../errors/AppError';
import { useWorkspaceDetail } from '../hooks/useWorkspaceDetail';
import { IDLE_STOP_SHORT } from '../lib/workspaceStatus';
import styles from './WorkspaceDetailPage.module.css';

const TITLE_ID = 'workspace-detail-title';

/** 유휴 자동 중지 안내(036 SPEC "문구와 자리"). 유휴 시간은 바뀔 수 있어 적지 않는다. */
const IDLE_STOP_TEXT =
  '오래 쓰지 않아 자동으로 중지했어요. 파일은 그대로 있으니 시작하면 이어서 쓸 수 있어요.';

/** 상세 화면 본문. 판단은 hook·lib가 하고 여기서는 결과를 그린다. */
function WorkspaceDetailContent(): ReactElement {
  const detail = useWorkspaceDetail();
  const { name, screen, titleRef } = detail;
  const notFound = screen.kind === 'notFound';
  const view = screen.kind === 'detail' ? screen.view : null;

  return (
    <section className={styles.page} aria-labelledby={TITLE_ID}>
      <PageHeader
        breadcrumb={[{ label: 'Workspace', to: '/' }, { label: name }]}
        title={notFound ? 'workspace를 찾을 수 없어요' : name}
        titleId={TITLE_ID}
        titleRef={titleRef}
        actions={
          view === null ? undefined : (
            <div className={styles.headActions}>
              <StatusBadge status={view.status} />
              <WorkspaceActions
                name={view.name}
                actions={view.actions}
                size="md"
                // await 없이 부른다: 빈 탭을 클릭 핸들러 안에서 동기로 열어야 한다.
                onOpen={detail.open}
                onStart={detail.start}
                onStop={detail.stop}
                onDeleteRequest={detail.requestDelete}
                menuButtonRef={detail.registerMenu}
              />
            </div>
          )
        }
      />

      {/* 실패 사유는 상태 배지 바로 아래 띠에 둔다(함께 읽힌다). 앞은 목록 ⓘ 이름과 같은 짧은 사유(053). */}
      {view !== null && view.failureText !== null && (
        <p className={styles.failure}>
          <strong>{view.failureShort}</strong> {view.failureText}
        </p>
      )}
      {/* 유휴 자동 중지 안내도 같은 자리·모양이다(036, 053). 실패 안내와 함께 보이지 않는다. */}
      {view !== null && view.idleStopped && (
        <p className={styles.idle}>
          <strong>{IDLE_STOP_SHORT}</strong> {IDLE_STOP_TEXT}
        </p>
      )}

      {/* 갱신 실패 안내. 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
      <NoticeBar
        message={
          detail.refreshFailed
            ? ErrorCode.WORKSPACE_REFRESH_FAILED.message
            : null
        }
      />

      {screen.kind === 'loading' && <p className={styles.text}>불러오는 중…</p>}

      {screen.kind === 'failed' && (
        <div>
          <FormAlert
            tone="error"
            message={(screen.error ?? ErrorCode.UNKNOWN_ERROR).message}
          />
          <Button onClick={detail.retry} aria-label="workspace 다시 시도">
            다시 시도
          </Button>
        </div>
      )}

      {notFound && (
        <div className={styles.notFound}>
          <p className={styles.text}>이미 삭제됐거나 없는 이름이에요.</p>
          <Link to="/" className={styles.link}>
            목록으로
          </Link>
        </div>
      )}

      {screen.kind === 'detail' && (
        <>
          <div className={styles.cards}>
            <WorkspaceOverview view={screen.view} />
            <WorkspaceAccessPanel
              name={screen.view.name}
              url={screen.view.url}
              canCopyUrl={screen.view.canCopyUrl}
              canCopyToken={screen.view.canCopyToken}
              copied={detail.copied}
              announcement={detail.copyAnnouncement}
              // await 없이 부른다: 클립보드 쓰기는 클릭 안에서 시작해야 한다(Safari).
              onCopyUrl={detail.copyUrl}
              onCopyToken={detail.copyToken}
            />
            <WorkspaceMonthUsage
              usage={screen.usage}
              onRetry={detail.retryUsage}
            />
          </div>
        </>
      )}

      {detail.deleteTarget !== null && (
        <WorkspaceDeleteDialog
          key={detail.deleteTarget.name}
          name={detail.deleteTarget.name}
          size={detail.deleteTarget.size}
          canDelete={detail.deleteTarget.canDelete}
          onConfirm={detail.confirmDelete}
          onClose={detail.cancelDelete}
        />
      )}
    </section>
  );
}

/**
 * workspace 상세 화면(`/workspaces/:name`). 같은 라우트에서 이름만 바뀌면 hook이 그대로 살아 모달 대상·진행 중인
 * 요청이 다음 이름에 남으므로, 이름을 `key`로 본문을 다시 마운트한다(027 PLAN).
 */
export function WorkspaceDetailPage(): ReactElement {
  const name = useParams().name ?? '';
  return <WorkspaceDetailContent key={name} />;
}
