import type { ReactElement } from 'react';

/** 첫 화면. 첫 기능을 구현할 때 이 화면을 바꾸거나 새 page로 대체한다. */
export function HomePage(): ReactElement {
  return (
    <main>
      <h1>K8s Lab Console</h1>
    </main>
  );
}
