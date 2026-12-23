import { AppError, ErrorCode } from '../errors/AppError';

function clipboardWriteFailed(cause?: unknown): AppError {
  return new AppError(ErrorCode.CLIPBOARD_WRITE_FAILED, { cause });
}

/** 브라우저 클립보드. 보안 출처(HTTPS·localhost)가 아니거나 지원하지 않으면 null. */
function getClipboard(): Clipboard | null {
  return globalThis.navigator?.clipboard ?? null;
}

/**
 * 글자를 클립보드에 쓴다(URL 복사). 지원하지 않거나 브라우저가 막으면 `CLIPBOARD_WRITE_FAILED`.
 * 클릭 핸들러 안에서 await 없이 불러야 Safari가 막지 않는다.
 */
export async function writeClipboardText(text: string): Promise<void> {
  const clipboard = getClipboard();
  if (clipboard === null || typeof clipboard.writeText !== 'function') {
    throw clipboardWriteFailed();
  }
  try {
    await clipboard.writeText(text);
  } catch (error) {
    throw clipboardWriteFailed(error);
  }
}

/**
 * 나중에 정해지는 글자를 클립보드에 쓴다(토큰 복사, 027 PLAN "토큰 복사는 Promise를 담은 `ClipboardItem`").
 * - 글자는 `load`로 받는다. 클립보드에 쓸 수 없으면 `load`를 부르지 않고 `CLIPBOARD_WRITE_FAILED`(쓰지 못할 토큰을
 *   받아 오지 않는다).
 * - `ClipboardItem`이 있으면 바로 `write`에 Promise를 넘긴다. Safari는 await 뒤의 쓰기를 유저 동작이 아니라며
 *   막으므로, 클릭 핸들러 안에서 await 없이 불러야 한다.
 * - 없으면 `text`를 기다린 뒤 `writeText`로 쓴다(그때 막히면 `CLIPBOARD_WRITE_FAILED`).
 * - `load`의 Promise(`text`)가 거절되면 아무것도 쓰지 않고 그 에러를 그대로 던진다. `write`의 거절 사유는 브라우저마다 달라
 *   쓰지 않고, `text`의 결과로 원인을 가른다(`text`는 성공했는데 쓰기가 실패하면 `CLIPBOARD_WRITE_FAILED`).
 */
export async function writeClipboardTextFrom(
  load: () => Promise<string>,
): Promise<void> {
  const clipboard = getClipboard();
  if (clipboard === null) throw clipboardWriteFailed();
  if (
    clipboard !== null &&
    typeof clipboard.write === 'function' &&
    typeof globalThis.ClipboardItem === 'function'
  ) {
    const text = load();
    const blob = text.then(
      (value) => new Blob([value], { type: 'text/plain' }),
    );
    // write가 blob을 읽지 않고 실패하면 거절이 처리되지 않은 채 남는다. 원인은 아래에서 text로 본다.
    blob.catch(() => {});
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch (error) {
      // text가 거절됐으면 그 에러를 그대로 던진다(상세 실패, 토큰 없음, 취소).
      await text;
      // Promise 값을 받지 못하는 옛 `ClipboardItem`도 여기로 온다(PLAN에서 받아들임).
      throw clipboardWriteFailed(error);
    }
  }
  if (typeof clipboard.writeText !== 'function') throw clipboardWriteFailed();
  await writeClipboardText(await load());
}
