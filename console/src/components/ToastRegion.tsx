import { useState, type FocusEvent, type ReactElement } from 'react';
import { toastSpeech } from '../lib/toastText';
import type { Toast, ToastHold } from '../types/toast';
import { Button } from './Button';
import { ToastIcon } from './ToastIcon';
import styles from './ToastRegion.module.css';

export type ToastRegionProps = {
  /** 맨 앞이 가장 새 것(맨 위). */
  toasts: readonly Toast[];
  onDismiss: (toast: Toast) => void;
  /** 다음 동작 버튼. 토스트 닫기·초점·`run`은 부르는 쪽(레이아웃)이 한다. */
  onAction: (toast: Toast) => void;
  onHold: (hold: ToastHold) => void;
};

/**
 * 토스트 영역(SPEC "토스트", "반응형·접근성 > 토스트"). 표시 전용이다.
 * - 화면 읽기용 `role="status"`는 늘 그려 두고, 새로 나타난 토스트의 문구만 넣는다(새로 붙인 live region은 잘
 *   읽히지 않고, 버튼 글자까지 함께 읽히지 않게 한다). 보이는 토스트 목록은 live region이 아니다.
 * - 모달이 열린 동안에는 바깥이 inert라 토스트를 누를 수 없다. 삭제는 모달을 닫은 뒤 요청하므로 받아들인다(PLAN).
 * - 토스트는 초점을 가져가지 않는다. 마우스가 올라가거나 초점이 안에 있으면 `onHold`로 알린다.
 * - 모양(050): 종류 아이콘 · 굵은 제목과 설명 · 아래 다음 동작, ✕ 닫기는 오른쪽 위. 종류는 아이콘 모양·색과 제목 문장
 *   ("…실패했어요")으로 구분한다. ✕는 DOM 마지막이라 키보드 순서는 다음 동작 → 닫기이고, 자리만 grid로 옮긴다.
 */
export function ToastRegion({
  toasts,
  onDismiss,
  onAction,
  onHold,
}: ToastRegionProps): ReactElement {
  // 알린 토스트(UI 지역 상태). 더 큰 id(새 토스트)가 나타날 때만 바꾼다. 가장 새 토스트가 닫혀 목록이 줄 때
  // 남은 토스트를 다시 읽지 않게 한다. 토스트가 모두 사라지면 문구만 비운다(지우기는 읽지 않는다).
  const [announced, setAnnounced] = useState<{
    id: number;
    message: string | null;
  }>({ id: 0, message: null });
  const latest = toasts[0];
  if (latest !== undefined && latest.id > announced.id) {
    setAnnounced({ id: latest.id, message: toastSpeech(latest) });
  } else if (latest === undefined && announced.message !== null) {
    setAnnounced({ id: announced.id, message: null });
  }

  return (
    <>
      <div role="status" className={styles.announcer}>
        {announced.message === null ? null : (
          // 같은 문구가 다시 와도(같은 key 바꾸기, 새 id) 새 노드로 바꿔 읽히게 한다.
          <span key={announced.id}>{announced.message}</span>
        )}
      </div>
      {/* 보이는 목록은 live region이 아니라 토스트가 있을 때만 그린다(빈 "알림" 영역을 남기지 않는다). */}
      {toasts.length > 0 && (
        <section aria-label="알림" className={styles.region}>
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={styles.toast}
              onMouseEnter={() =>
                onHold({ id: toast.id, reason: 'hover', held: true })
              }
              onMouseLeave={() =>
                onHold({ id: toast.id, reason: 'hover', held: false })
              }
              onFocus={() =>
                onHold({ id: toast.id, reason: 'focus', held: true })
              }
              onBlur={(event: FocusEvent<HTMLDivElement>) => {
                // 토스트 안에서 초점이 옮겨 갈 때는 풀지 않는다.
                const next = event.relatedTarget;
                if (
                  next instanceof Node &&
                  event.currentTarget.contains(next)
                ) {
                  return;
                }
                onHold({ id: toast.id, reason: 'focus', held: false });
              }}
            >
              <span className={styles.icon}>
                <ToastIcon tone={toast.tone} />
              </span>
              <div className={styles.text}>
                <p className={styles.title}>{toast.title}</p>
                {toast.detail !== null && (
                  <p className={styles.detail}>{toast.detail}</p>
                )}
              </div>
              {toast.action !== null && (
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={toast.action.ariaLabel}
                    onClick={() => onAction(toast)}
                  >
                    {toast.action.label}
                  </Button>
                </div>
              )}
              <Button
                variant="ghost"
                size="iconSm"
                className={styles.close}
                aria-label="알림 닫기"
                onClick={() => onDismiss(toast)}
              >
                ×
              </Button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
