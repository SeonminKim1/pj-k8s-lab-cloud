import type { ReactElement, ReactNode, Ref } from 'react';
import { Link } from 'react-router';
import styles from './PageHeader.module.css';

/** 브레드크럼 항목 하나. 마지막 항목(지금 화면)은 `to`가 있어도 링크로 그리지 않는다. */
export type BreadcrumbItem = {
  label: string;
  to?: string;
};

export type PageHeaderProps = {
  /** 위치. 앞에서부터 순서대로, 마지막이 지금 화면. 두 단계 이상일 때만 그린다. */
  breadcrumb: readonly BreadcrumbItem[];
  title: string;
  /** `h1`의 id. 화면 영역이 `aria-labelledby`로 가리킨다. */
  titleId: string;
  /** 초점을 옮길 대상(`h1`, `tabIndex=-1`). */
  titleRef?: Ref<HTMLHeadingElement>;
  /** 제목 오른쪽 동작 자리. */
  actions?: ReactNode;
};

/** 화면마다 그리는 브레드크럼과 페이지 머리(SPEC "화면별 브레드크럼과 페이지 머리"). */
export function PageHeader({
  breadcrumb,
  title,
  titleId,
  titleRef,
  actions,
}: PageHeaderProps): ReactElement {
  const lastIndex = breadcrumb.length - 1;
  // 한 단계뿐이면 바로 아래 제목과 같은 말이라 그리지 않는다.
  const showBreadcrumb = breadcrumb.length > 1;
  return (
    <div className={styles.header}>
      {showBreadcrumb && (
        <nav aria-label="위치">
          <ol className={styles.crumbs}>
            {breadcrumb.map((item, index) => (
              <li key={`${index}-${item.label}`} className={styles.crumb}>
                {index === lastIndex || item.to === undefined ? (
                  <span
                    aria-current={index === lastIndex ? 'page' : undefined}
                    className={index === lastIndex ? styles.current : undefined}
                  >
                    {item.label}
                  </span>
                ) : (
                  <Link to={item.to} className={styles.link}>
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className={styles.head}>
        <h1 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        {actions !== undefined && (
          <div className={styles.actions}>{actions}</div>
        )}
      </div>
    </div>
  );
}
