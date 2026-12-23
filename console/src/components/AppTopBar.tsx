import type { KeyboardEventHandler, ReactElement, Ref } from 'react';
import { formatAmount, formatMonthUsageLabel } from '../lib/usageFormat';
import type { MonthlyTotal } from '../types/usage';
import styles from './AppTopBar.module.css';
import { BrandMark } from './BrandMark';
import { Button } from './Button';

export type AppTopBarProps = {
  /** 이번 달 금액. 아직 모르거나 처음부터 실패했으면 null(자리만 둔다). */
  monthlyTotal: MonthlyTotal | null;
  /** 좁은 화면에서 사이드바가 펼쳐졌는지. */
  menuOpen: boolean;
  /** 메뉴 버튼이 여닫는 사이드바의 id. */
  sidebarId: string;
  menuButtonRef?: Ref<HTMLButtonElement>;
  onToggleMenu: () => void;
  /** 메뉴 버튼에서 누른 키(Esc로 닫기). */
  onMenuKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
};

/**
 * 상단바: 좁은 화면의 메뉴 버튼, 제품 이름, 오른쪽 끝의 그 달 금액(SPEC "구성", "상단바 이번 달 금액").
 * 메뉴 버튼은 768px 이상에서 CSS로 숨긴다. 금액은 `role="status"`가 아니다(화면 이동마다 읽지 않게).
 */
export function AppTopBar({
  monthlyTotal,
  menuOpen,
  sidebarId,
  menuButtonRef,
  onToggleMenu,
  onMenuKeyDown,
}: AppTopBarProps): ReactElement {
  return (
    <header className={styles.bar}>
      <Button
        ref={menuButtonRef}
        variant="ghost"
        size="sm"
        className={styles.menuButton}
        aria-expanded={menuOpen}
        aria-controls={sidebarId}
        onClick={onToggleMenu}
        onKeyDown={onMenuKeyDown}
      >
        메뉴
      </Button>
      <p className={styles.brand}>
        <BrandMark />
        <span className={styles.name}>K8s Lab Console</span>
      </p>
      <p className={styles.month}>
        {monthlyTotal !== null && (
          <>
            <span className={styles.monthLabel}>
              {formatMonthUsageLabel(monthlyTotal.month)}
            </span>{' '}
            <strong className={styles.amount}>
              {formatAmount(monthlyTotal.amount)}
            </strong>
          </>
        )}
      </p>
    </header>
  );
}
