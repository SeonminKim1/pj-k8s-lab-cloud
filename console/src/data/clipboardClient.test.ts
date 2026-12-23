import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { writeClipboardText, writeClipboardTextFrom } from './clipboardClient';

type FakeClipboard = {
  writeText?: ReturnType<typeof vi.fn>;
  write?: ReturnType<typeof vi.fn>;
};

const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function setClipboard(clipboard: FakeClipboard | undefined): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: clipboard,
    configurable: true,
  });
}

/** 받은 데이터를 바로 꺼내 볼 수 있는 가짜 `ClipboardItem`. */
class FakeClipboardItem {
  readonly items: Record<string, Promise<Blob>>;
  constructor(items: Record<string, Promise<Blob>>) {
    this.items = items;
  }
}

/** 실제 브라우저처럼 item의 Promise를 기다려 글자를 꺼낸다. */
function readingWrite(written: string[]) {
  return vi.fn(async (items: FakeClipboardItem[]) => {
    const blob = await items[0].items['text/plain'];
    written.push(await blob.text());
  });
}

function expectCode(error: unknown, code: string): void {
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

beforeEach(() => {
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (original === undefined) {
    // jsdom 기본값(없음)으로 되돌린다.
    Reflect.deleteProperty(navigator, 'clipboard');
  } else {
    Object.defineProperty(navigator, 'clipboard', original);
  }
});

describe('writeClipboardText', () => {
  it('writeText로 쓴다', async () => {
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    setClipboard(clipboard);
    await writeClipboardText('http://lab.example/');
    expect(clipboard.writeText).toHaveBeenCalledWith('http://lab.example/');
  });

  it('클립보드가 없거나 막히면 CLIPBOARD_WRITE_FAILED', async () => {
    setClipboard(undefined);
    await writeClipboardText('x').then(
      () => expect.unreachable(),
      (error: unknown) =>
        expectCode(error, ErrorCode.CLIPBOARD_WRITE_FAILED.code),
    );
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    await writeClipboardText('x').then(
      () => expect.unreachable(),
      (error: unknown) =>
        expectCode(error, ErrorCode.CLIPBOARD_WRITE_FAILED.code),
    );
  });
});

describe('writeClipboardTextFrom', () => {
  it('ClipboardItem이 있으면 await 전에 write를 부르고 Promise의 글자를 쓴다', async () => {
    const written: string[] = [];
    const clipboard = { writeText: vi.fn(), write: readingWrite(written) };
    setClipboard(clipboard);
    let resolve: (value: string) => void = () => {};
    const text = new Promise<string>((r) => {
      resolve = r;
    });
    const done = writeClipboardTextFrom(() => text);
    // 유저 동작 안에서 바로 불렸다(Safari).
    expect(clipboard.write).toHaveBeenCalledTimes(1);
    resolve('secret-token');
    await done;
    expect(written).toEqual(['secret-token']);
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('Promise가 거절되면 아무것도 쓰지 않고 그 에러를 던진다', async () => {
    const written: string[] = [];
    setClipboard({ writeText: vi.fn(), write: readingWrite(written) });
    const notReady = new AppError(ErrorCode.WORKSPACE_TOKEN_NOT_READY);
    await writeClipboardTextFrom(() => Promise.reject(notReady)).then(
      () => expect.unreachable(),
      (error: unknown) => expect(error).toBe(notReady),
    );
    expect(written).toEqual([]);
  });

  it('글자는 받았는데 write가 막히면 CLIPBOARD_WRITE_FAILED', async () => {
    setClipboard({
      writeText: vi.fn(),
      write: vi
        .fn()
        .mockRejectedValue(new DOMException('no', 'NotAllowedError')),
    });
    await writeClipboardTextFrom(() => Promise.resolve('t')).then(
      () => expect.unreachable(),
      (error: unknown) =>
        expectCode(error, ErrorCode.CLIPBOARD_WRITE_FAILED.code),
    );
  });

  it('write가 item을 읽지 않고 실패해도 Promise의 거절이 원인이다', async () => {
    setClipboard({
      writeText: vi.fn(),
      write: vi
        .fn()
        .mockRejectedValue(new DOMException('no', 'NotAllowedError')),
    });
    const notFound = new AppError(ErrorCode.WORKSPACE_NOT_FOUND);
    await writeClipboardTextFrom(() => Promise.reject(notFound)).then(
      () => expect.unreachable(),
      (error: unknown) => expect(error).toBe(notFound),
    );
  });

  it('ClipboardItem이 없으면 기다린 뒤 writeText로 쓴다', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    const clipboard = {
      writeText: vi.fn().mockResolvedValue(undefined),
      write: vi.fn(),
    };
    setClipboard(clipboard);
    await writeClipboardTextFrom(() => Promise.resolve('t'));
    expect(clipboard.writeText).toHaveBeenCalledWith('t');
    expect(clipboard.write).not.toHaveBeenCalled();
  });

  it('ClipboardItem이 없고 Promise가 거절되면 writeText를 부르지 않는다', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    const clipboard = { writeText: vi.fn() };
    setClipboard(clipboard);
    const notReady = new AppError(ErrorCode.WORKSPACE_TOKEN_NOT_READY);
    await writeClipboardTextFrom(() => Promise.reject(notReady)).then(
      () => expect.unreachable(),
      (error: unknown) => expect(error).toBe(notReady),
    );
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('클립보드가 없으면 글자를 받아 오지 않고 CLIPBOARD_WRITE_FAILED', async () => {
    for (const clipboard of [undefined, { write: vi.fn() }]) {
      vi.stubGlobal('ClipboardItem', undefined);
      setClipboard(clipboard);
      const load = vi.fn(() => Promise.resolve('t'));
      await writeClipboardTextFrom(load).then(
        () => expect.unreachable(),
        (error: unknown) =>
          expectCode(error, ErrorCode.CLIPBOARD_WRITE_FAILED.code),
      );
      expect(load).not.toHaveBeenCalled();
    }
  });
});
