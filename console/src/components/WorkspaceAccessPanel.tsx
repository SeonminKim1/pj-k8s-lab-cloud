import type { ReactElement } from 'react';
import type { CopiedState } from '../hooks/useWorkspaceCopy';
import { CopyField } from './CopyField';
import card from './DetailCard.module.css';
import styles from './WorkspaceAccessPanel.module.css';

export type WorkspaceAccessPanelProps = {
  name: string;
  /** 접속 URL. operator가 아직 쓰지 않았으면 null. */
  url: string | null;
  canCopyUrl: boolean;
  canCopyToken: boolean;
  /** 대상별 복사됨(성공 뒤 2초). */
  copied: CopiedState;
  /** 숨긴 `role="status"`에 둘 복사 결과 문장(없으면 null). */
  announcement: string | null;
  /** 클릭 핸들러에서 await 없이 부른다(클립보드). */
  onCopyUrl: () => void;
  onCopyToken: () => void;
};

/**
 * 상세 화면의 접속 영역(027 SPEC 접속, 053 SPEC "접속 카드"): 쓰는 법, URL·토큰 값 칸과 복사 버튼, 경고.
 * 토큰은 화면에 보이지 않는다(복사만 한다). 복사 결과는 늘 그려 둔 숨긴 `role="status"`가 읽는다.
 */
export function WorkspaceAccessPanel({
  name,
  url,
  canCopyUrl,
  canCopyToken,
  copied,
  announcement,
  onCopyUrl,
  onCopyToken,
}: WorkspaceAccessPanelProps): ReactElement {
  return (
    <section className={card.card} aria-labelledby="workspace-access-title">
      <h2 id="workspace-access-title" className={card.heading}>
        접속
      </h2>
      <p className={styles.howTo}>
        <strong>열기</strong>를 누르면 토큰 없이 바로 들어가요. 다른 브라우저나
        기기에서는 URL로 들어가 토큰을 붙여 넣으세요.
      </p>
      <dl className={styles.fields}>
        <CopyField
          label="접속 URL"
          value={
            url === null
              ? { kind: 'empty', text: '실행되면 보여요' }
              : { kind: 'text', text: url }
          }
          buttonName={`${name} 접속 URL 복사`}
          enabled={canCopyUrl}
          copied={copied.url}
          onCopy={onCopyUrl}
        />
        <CopyField
          label="토큰"
          value={{ kind: 'masked' }}
          buttonName={`${name} 토큰 복사`}
          enabled={canCopyToken}
          copied={copied.token}
          onCopy={onCopyToken}
        />
      </dl>
      <p className={styles.warning}>
        토큰은 비밀번호와 같아요. 다른 사람과 공유하지 마세요.
      </p>
      <p role="status" className={styles.srOnly}>
        {announcement ?? ''}
      </p>
    </section>
  );
}
