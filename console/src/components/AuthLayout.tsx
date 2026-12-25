import type { ReactElement, ReactNode } from 'react';
import styles from './AuthLayout.module.css';
import { BrandMark } from './BrandMark';

/**
 * 로그인 전 방문자에게 서비스가 무엇인지 알리는 두 문장(033, 문구는 043 SPEC). 유휴 시간은 운영 설정으로
 * 바뀔 수 있어 적지 않는다(036과 같은 규칙).
 */
const SERVICE_INTRO = [
  '나만의 JupyterLab 실습 환경을 클릭 한 번으로.',
  '오래 쓰지 않으면 알아서 멈춰서 요금이 새지 않아요.',
] as const;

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
            <p className={styles.intro}>
              {SERVICE_INTRO[0]}
              <br />
              {SERVICE_INTRO[1]}
            </p>
          </>
        )}
        <h1 className={styles.title}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
