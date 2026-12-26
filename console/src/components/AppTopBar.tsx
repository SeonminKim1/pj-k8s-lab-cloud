import {
  useId,
  type KeyboardEventHandler,
  type ReactElement,
  type Ref,
} from 'react';
import { Link } from 'react-router';
import type { CurrentUserState } from '../hooks/useCurrentUser';
import { formatAmount, formatMonthUsageLabel } from '../lib/usageFormat';
import { TRIAL_USER_ID } from '../types/auth';
import type { MonthlyTotal } from '../types/usage';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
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
  /** 내 정보 조회 상태(401은 hook이 로그인 화면으로 보내므로 오지 않는다). */
  user: CurrentUserState;
  onRetryUser: () => void;
  /** 계정 메뉴의 "사용량 보기"(`/usage`로 이동). */
  onShowUsage: () => void;
  onLogout: () => void;
};

/** 계정 메뉴 머리 글자(037 SPEC "계정 메뉴" 표). */
function accountHeader(user: CurrentUserState): string {
  switch (user.status) {
    case 'loading':
      return '불러오는 중…';
    case 'ready':
      // 공용 체험 계정은 예약 도메인 이메일 대신 "체험 계정"(046 SPEC).
      return user.user.id === TRIAL_USER_ID ? '체험 계정' : user.user.email;
    case 'error':
      return '내 정보를 불러오지 못했어요';
  }
}

function PersonIcon(): ReactElement {
  return (
    <svg
      className={styles.personIcon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
    </svg>
  );
}

/**
 * 상단바: 좁은 화면의 메뉴 버튼, 제품 이름(목록 링크, 043), 그 달 금액(라벨·금액 두 줄, 043)(025 SPEC "구성", "상단바 이번 달 금액"), 오른쪽 끝의
 * 계정 메뉴(037 SPEC "계정 메뉴"). 메뉴를 열면 초점이 항목으로 가 머리가 읽히지 않으므로, 같은 글자를 늘 있는
 * 숨긴 글자로 두고 계정 버튼의 설명으로 준다(불러오는 중에는 설명 없음).
 * 메뉴 버튼은 768px 이상에서 CSS로 숨긴다. 금액은 `role="status"`가 아니다(화면 이동마다 읽지 않게).
 */
export function AppTopBar({
  monthlyTotal,
  menuOpen,
  sidebarId,
  menuButtonRef,
  onToggleMenu,
  onMenuKeyDown,
  user,
  onRetryUser,
  onShowUsage,
  onLogout,
}: AppTopBarProps): ReactElement {
  const descriptionId = useId();
  const header = accountHeader(user);
  const described = user.status !== 'loading';
  const accountItems: ActionMenuItem[] = [
    ...(user.status === 'error'
      ? [
          {
            key: 'retry',
            label: '내 정보 다시 시도',
            disabled: false,
            onSelect: onRetryUser,
          },
        ]
      : []),
    {
      key: 'usage',
      label: '사용량 보기',
      disabled: false,
      onSelect: onShowUsage,
    },
    { key: 'logout', label: '로그아웃', disabled: false, onSelect: onLogout },
  ];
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
      {/* 링크는 로고·이름 폭만 차지하고, 남는 빈 칸은 바깥 `p`가 채운다(043 SPEC "제품 이름 링크"). */}
      <p className={styles.brand}>
        <Link to="/" className={styles.brandLink}>
          <BrandMark />
          <span className={styles.name}>K8s Lab Console</span>
        </Link>
      </p>
      {/* 값을 모르면 세로선도 그리지 않는다(043 SPEC "금액 영역"). */}
      {monthlyTotal !== null && (
        <p className={styles.month}>
          <span className={styles.monthLabel}>
            {formatMonthUsageLabel(monthlyTotal.month)}
          </span>{' '}
          <strong className={styles.amount}>
            {formatAmount(monthlyTotal.amount)}
          </strong>
        </p>
      )}
      <ActionMenu
        label="계정 메뉴"
        trigger={<PersonIcon />}
        buttonSize="icon"
        className={styles.account}
        header={header}
        describedBy={described ? descriptionId : undefined}
        items={accountItems}
      />
      {described && (
        <span id={descriptionId} className={styles.hidden}>
          {header}
        </span>
      )}
    </header>
  );
}
