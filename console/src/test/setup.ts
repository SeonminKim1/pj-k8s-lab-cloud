import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { installMatchMedia, resetMatchMedia } from './matchMedia';

// vitest globals를 쓰지 않으므로 테스트마다 렌더링 결과를 직접 정리한다.
afterEach(() => {
  cleanup();
  resetMatchMedia();
});

// jsdom에는 matchMedia가 없다(좁은 화면 사이드바가 구독한다). 대체는 `matchMedia.ts`.
if (typeof window.matchMedia !== 'function') installMatchMedia();

// jsdom에는 <dialog>의 showModal·close가 없다(`open` getter만 있다). 열림 속성만 바꾸는 최소 대체를
// 둔다. 이미 열린 대화상자에 showModal을 부르면 브라우저처럼 InvalidStateError를 던져, StrictMode
// 대비 처리(`open`이면 부르지 않기)가 빠지면 테스트가 잡게 한다. 모달의 inert·Esc·초점 이동은
// 흉내 내지 않는다(Esc는 테스트에서 cancel 이벤트를 직접 보낸다).
if (!('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement): void {
      if (this.open) {
        throw new DOMException('이미 열린 dialog', 'InvalidStateError');
      }
      this.setAttribute('open', '');
    },
    close(this: HTMLDialogElement): void {
      if (!this.open) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
}

// jsdom에는 ResizeObserver가 없다. recharts `ResponsiveContainer`가 부르므로 아무것도 하지 않는
// 대체를 둔다(차트는 폭 0으로 그려지고, 막대·툴팁은 브라우저에서 확인한다).
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
