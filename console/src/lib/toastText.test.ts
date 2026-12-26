import { describe, expect, it } from 'vitest';
import { toastSpeech } from './toastText';

describe('toastSpeech', () => {
  it('제목 뒤에 마침표를 붙이고 설명을 잇는다', () => {
    expect(
      toastSpeech({
        title: 'lab1 시작을 요청했어요',
        detail: '준비되면 과금이 시작돼요.',
      }),
    ).toBe('lab1 시작을 요청했어요. 준비되면 과금이 시작돼요.');
  });

  it('설명이 없으면 제목과 마침표만', () => {
    expect(
      toastSpeech({ title: 'lab1 접속 URL을 복사했어요', detail: null }),
    ).toBe('lab1 접속 URL을 복사했어요.');
  });
});
