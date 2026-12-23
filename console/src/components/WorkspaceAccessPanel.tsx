import type { ReactElement } from 'react';
import { Button } from './Button';
import card from './DetailCard.module.css';

export type WorkspaceAccessPanelProps = {
  name: string;
  /** 접속 URL. operator가 아직 쓰지 않았으면 null. */
  url: string | null;
  canCopyUrl: boolean;
  canCopyToken: boolean;
  /** 클릭 핸들러에서 await 없이 부른다(클립보드). */
  onCopyUrl: () => void;
  onCopyToken: () => void;
};

/**
 * 상세 화면의 접속 영역(027 SPEC "표시 데이터" 접속): 접속 URL과 URL·토큰 복사 버튼.
 * 토큰은 화면에 보이지 않는다(복사만 한다).
 */
export function WorkspaceAccessPanel({
  name,
  url,
  canCopyUrl,
  canCopyToken,
  onCopyUrl,
  onCopyToken,
}: WorkspaceAccessPanelProps): ReactElement {
  return (
    <section className={card.card} aria-labelledby="workspace-access-title">
      <h2 id="workspace-access-title" className={card.heading}>
        접속
      </h2>
      <dl className={card.list}>
        <dt>접속 URL</dt>
        <dd>{url ?? '아직 준비 중이에요.'}</dd>
        <dt>토큰</dt>
        <dd>
          화면에 보이지 않아요. 복사해서 쓰세요.
          <span className={card.sub}>다른 사람과 공유하지 마세요.</span>
        </dd>
      </dl>
      <div className={card.buttons}>
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${name} 접속 URL 복사`}
          disabled={!canCopyUrl}
          onClick={onCopyUrl}
        >
          URL 복사
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${name} 토큰 복사`}
          disabled={!canCopyToken}
          onClick={onCopyToken}
        >
          토큰 복사
        </Button>
      </div>
    </section>
  );
}
