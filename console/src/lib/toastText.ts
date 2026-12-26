/**
 * 화면 읽기 도구가 읽을 토스트 문장(050 SPEC "반응형·접근성"). 제목 뒤에 마침표를 붙이고 설명을 잇는다.
 * 제목·설명으로 나누기 전의 한 문장과 같은 글자가 된다.
 */
export function toastSpeech({
  title,
  detail,
}: {
  title: string;
  detail: string | null;
}): string {
  return detail === null ? `${title}.` : `${title}. ${detail}`;
}
