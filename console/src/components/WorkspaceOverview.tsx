import type { ReactElement } from 'react';
import type { WorkspaceDetailView } from '../types/workspace';
import card from './DetailCard.module.css';
import { PriceText } from './PriceText';
import { SizeTag } from './SizeTag';
import { SpecText } from './SpecText';
import jupyterLogoUrl from '../assets/jupyter-logomark.svg';

export type WorkspaceOverviewProps = {
  view: WorkspaceDetailView;
};

/**
 * 상세 화면의 개요(027 SPEC "표시 데이터", 053 "상세 카드"): 타입(로고), 인스턴스 유형, 사양(숫자 + 흐린 단위), 요금, 만든 시각.
 * 사양을 모르면 "—".
 */
export function WorkspaceOverview({
  view,
}: WorkspaceOverviewProps): ReactElement {
  const { spec } = view;
  return (
    <section className={card.card} aria-labelledby="workspace-overview-title">
      <h2 id="workspace-overview-title" className={card.heading}>
        개요
      </h2>
      <dl className={card.list}>
        <dt>타입</dt>
        <dd className={card.inline}>
          {/* 목록 이름 칸과 같은 로고(041). 장식이라 읽지 않는다. */}
          {view.logo === 'jupyter' && (
            <img src={jupyterLogoUrl} alt="" width={14} height={18} />
          )}
          {view.type}
        </dd>
        <dt>인스턴스 유형</dt>
        <dd>
          <SizeTag size={view.size} level={view.sizeLevel} />
        </dd>
        <dt>CPU</dt>
        <dd>
          <SpecText value={spec?.cpu ?? null} />
        </dd>
        <dt>메모리</dt>
        <dd>
          <SpecText value={spec?.memory ?? null} />
        </dd>
        <dt>디스크</dt>
        <dd>
          <SpecText value={spec?.storage ?? null} />
          <span className={card.aside}>과금하지 않아요</span>
        </dd>
        <dt>요금</dt>
        <dd>
          <PriceText price={view.price} />
        </dd>
        <dt>만든 시각</dt>
        <dd>{view.createdAtText}</dd>
      </dl>
    </section>
  );
}
