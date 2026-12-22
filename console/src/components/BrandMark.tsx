import type { ReactElement } from 'react';

export type BrandMarkProps = {
  /** 한 변 크기(px). 기본 22. */
  size?: number;
};

/** 제품 이름 앞의 브랜드 표시(플라스크 모양). 장식이라 화면 읽기에서 숨긴다. 색은 부모의 `color`를 따른다. */
export function BrandMark({ size = 22 }: BrandMarkProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-9V3" />
      <path d="M7.5 15h9" />
    </svg>
  );
}
