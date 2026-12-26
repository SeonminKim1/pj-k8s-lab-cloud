/**
 * 키보드 초점인지(`:focus-visible`). 마우스로 누른 뒤 코드가 옮긴 초점에는 툴팁을 열지 않는다(049 SPEC "툴팁 공통 규칙").
 * jsdom은 이 판정을 흉내 내지 못해 테스트가 바꿀 수 있게 객체에 둔다.
 */
export const keyboardFocus = {
  isVisible(element: Element): boolean {
    try {
      return element.matches(':focus-visible');
    } catch {
      return true; // 선택자를 모르는 브라우저는 초점이면 연다.
    }
  },
};
