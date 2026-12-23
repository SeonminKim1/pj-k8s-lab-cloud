import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useLocation } from 'react-router';

/** 사이드바가 늘 보이는 폭. AppTopBar·AppSidebar·ConsoleLayoutPage의 CSS 경계와 같다. */
export const WIDE_LAYOUT_QUERY = '(min-width: 768px)';

/** 좁은 화면 사이드바의 펼침(SPEC "좁은 화면"). */
export type SidebarDisclosure = {
  open: boolean;
  toggle: () => void;
  /** 메뉴 버튼. Esc로 닫으면 초점을 여기로 옮긴다. */
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  /** 사이드바와 메뉴 버튼의 `onKeyDown`. 초점이 그 안에 있을 때만 Esc를 받는다. */
  onKeyDown: (event: KeyboardEvent) => void;
};

/**
 * 이동이 일어나면(`location.key`가 바뀌면) 닫는다. 메뉴·링크, 지금 화면 메뉴를 다시 누름, 뒤로 가기
 * 모두다. 렌더 중에 이전 key와 비교해 바로 닫힘으로 되돌린다(effect로 지우면 한 번 펼친 채 그린다).
 * 768px 이상이 되면 닫힘으로 되돌린다(다시 좁히면 닫혀 있다). Esc는 전역이 아니라 사이드바·메뉴
 * 버튼의 키 이벤트로만 받아 만들기 대화상자의 Esc와 겹치지 않는다.
 */
export function useSidebarDisclosure(): SidebarDisclosure {
  const { key } = useLocation();
  const [state, setState] = useState({ open: false, key });
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  if (state.key !== key) setState({ open: false, key });
  const open = state.key === key && state.open;

  useEffect(() => {
    const query = window.matchMedia(WIDE_LAYOUT_QUERY);
    const onChange = (event: MediaQueryListEvent): void => {
      if (event.matches) setState((current) => ({ ...current, open: false }));
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const toggle = useCallback(() => {
    setState((current) => ({ ...current, open: !current.open }));
  }, []);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !open) return;
      setState((current) => ({ ...current, open: false }));
      menuButtonRef.current?.focus();
    },
    [open],
  );

  return { open, toggle, menuButtonRef, onKeyDown };
}
