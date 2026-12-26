/** 토스트의 다음 동작 버튼. `run`은 누를 때 부른다(토스트는 부르기 전에 닫힌다). */
export type ToastAction = {
  /** 화면에 보이는 글자(예: "다시 시도"). */
  label: string;
  /** 무엇에 대한 것인지 밝힌 이름(예: "lab1 중지 다시 시도"). */
  ariaLabel: string;
  /** 다음 동작이 화면을 옮기는지. 옮기면 누른 뒤 초점을 화면 제목으로 옮기지 않는다. */
  navigates: boolean;
  run: () => void;
};

/** 토스트 하나의 멈춤 원인이 켜지거나 꺼졌다는 알림. */
export type ToastHold = {
  id: number;
  reason: ToastHoldReason;
  held: boolean;
};

/** 토스트 종류. 성공·안내는 `info`(잠시 뒤 사라짐), 실패는 `error`(닫을 때까지 남음). */
export type ToastTone = 'info' | 'error';

/** `show`에 넘기는 토스트 내용. */
export type ToastInput = {
  /** 같은 `key`의 토스트가 있으면 새 것으로 바꾼다(예: "lab1:stop"). */
  key: string;
  tone: ToastTone;
  /** 굵은 제목 줄: 무엇이 일어났는지(마침표 없음, 050). */
  title: string;
  /** 제목 아래 보조 설명 줄(마침표로 끝남). 없으면 null. */
  detail: string | null;
  action: ToastAction | null;
};

/** 보이고 있는 토스트 하나. `id`는 보일 때마다 새로 붙는다(바꾼 토스트도 새 id). */
export type Toast = ToastInput & { id: number };

/** 토스트를 멈추게 하는 원인. 둘 다 풀려야 다시 센다. */
export type ToastHoldReason = 'hover' | 'focus';
