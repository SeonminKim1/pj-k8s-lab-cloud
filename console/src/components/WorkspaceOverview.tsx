import type { ReactElement } from 'react';
import type { WorkspaceDetailView } from '../types/workspace';
import card from './DetailCard.module.css';
import { PriceText } from './PriceText';
import { SizeTag } from './SizeTag';

export type WorkspaceOverviewProps = {
  view: WorkspaceDetailView;
};

/** 상세 화면의 개요(027 SPEC "표시 데이터"): 타입, 크기, 사양, 요금, 만든 시각. 사양을 모르면 "—". */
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
        <dd>{view.type}</dd>
        <dt>인스턴스 유형</dt>
        <dd>
          <SizeTag size={view.size} level={view.sizeLevel} />
        </dd>
        <dt>CPU</dt>
        <dd>{spec === null ? '—' : `${spec.cpu.value} ${spec.cpu.unit}`}</dd>
        <dt>메모리</dt>
        <dd>
          {spec === null ? '—' : `${spec.memory.value} ${spec.memory.unit}`}
        </dd>
        <dt>디스크</dt>
        <dd>
          {spec === null ? '—' : `${spec.storage.value} ${spec.storage.unit}`}
          <span className={card.sub}>과금하지 않아요</span>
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
