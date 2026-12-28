import type { ComponentPropsWithRef, ReactElement } from 'react';
import styles from './Button.module.css';

/** `success`는 동작이 끝났음을 잠깐 보이는 모양(접속 카드의 "복사됨", 053). 누르면 같은 동작을 다시 한다. */
export type ButtonVariant =
  'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
export type ButtonSize = 'md' | 'sm' | 'iconSm' | 'icon';

export type ButtonProps = ComponentPropsWithRef<'button'> & {
  /** 모양 종류(`docs/024-ui-design-system/spec.md` "Button"). 기본 `secondary`. */
  variant?: ButtonVariant;
  /** 높이. 기본 `md`(36px), `sm`은 30px, `iconSm`은 글자 하나(아이콘)를 담는 30px 정사각, `icon`은 36px 정사각(상단바). */
  size?: ButtonSize;
  /** 부모 폭을 꽉 채운다. */
  block?: boolean;
};

/**
 * 공통 버튼. 네이티브 `<button>` 속성(`ref`, `disabled`, `aria-*`, `onClick`)을 그대로 넘기고 모양만 정한다.
 * `type` 기본값은 `button`이다(폼 안에서 의도치 않은 제출을 막는다). `className`은 배치용으로 뒤에 붙인다.
 * 사용량 화면 안의 버튼에는 `aria-hidden` 요소를 두지 않는다(024 SPEC "사용량 화면의 장식". 레이아웃·목록·상세는 해당하지 않는다).
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  block = false,
  type = 'button',
  className,
  ...rest
}: ButtonProps): ReactElement {
  const classes = [
    styles.button,
    styles[variant],
    styles[size],
    block ? styles.block : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <button type={type} className={classes} {...rest} />;
}
