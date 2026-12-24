import type { ReactElement, ReactNode } from 'react';
import styles from './AuthLayout.module.css';
import { BrandMark } from './BrandMark';

/** 로그인 전 방문자에게 서비스가 무엇인지 알리는 한 줄(033 SPEC). 과금은 Ready부터라 "실행 중인 시간"이다. */
export const SERVICE_INTRO =
  '브라우저에서 바로 여는 JupyterLab 실습 환경이에요. 실행 중인 시간만큼만 초 단위로 요금이 붙어요.';

export type AuthLayoutProps = {
  title: string;
  /** 제목 위 브랜드 줄과 소개 문장. 제목이 이미 서비스 이름이면 끈다. */
  showBrand?: boolean;
  children: ReactNode;
};

/** 가운데 한 열 카드. 로그인·가입 화면이 함께 쓴다. 브랜드 줄 아래에 서비스 소개 한 줄을 둔다. */
export function AuthLayout({
  title,
  showBrand = true,
  children,
}: AuthLayoutProps): ReactElement {
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        {showBrand && (
          <>
            <p className={styles.brand}>
              <BrandMark />
              K8s Lab Console
            </p>
            <p className={styles.intro}>{SERVICE_INTRO}</p>
          </>
        )}
        <h1 className={styles.title}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
