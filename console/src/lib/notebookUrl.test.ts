import { describe, expect, it } from 'vitest';
import type { WorkspaceDetail } from '../types/workspace';
import { buildNotebookUrl, notebookUrlProblem } from './notebookUrl';

type Target = Pick<
  WorkspaceDetail,
  'status' | 'desiredState' | 'url' | 'token'
>;

const ready: Target = {
  status: 'running',
  desiredState: 'running',
  url: 'http://w1.127.0.0.1.sslip.io:8080/',
  token: 'abc',
};

describe('buildNotebookUrl', () => {
  it('{url}lab?token={token}', () => {
    expect(buildNotebookUrl(ready)).toBe(
      'http://w1.127.0.0.1.sslip.io:8080/lab?token=abc',
    );
    expect(notebookUrlProblem(ready)).toBeNull();
  });

  it('https도 연다', () => {
    expect(buildNotebookUrl({ ...ready, url: 'https://w1.example.com/' })).toBe(
      'https://w1.example.com/lab?token=abc',
    );
  });

  it('토큰을 URL 인코딩한다', () => {
    expect(buildNotebookUrl({ ...ready, token: 'a+b/c=&d' })).toBe(
      'http://w1.127.0.0.1.sslip.io:8080/lab?token=a%2Bb%2Fc%3D%26d',
    );
  });

  it('url 끝에 /가 없으면 붙인다', () => {
    expect(buildNotebookUrl({ ...ready, url: 'http://w1.example.com' })).toBe(
      'http://w1.example.com/lab?token=abc',
    );
  });
});

describe('notebookUrlProblem', () => {
  it.each<[string, Partial<Target>]>([
    ['token null', { token: null }],
    ['status pending', { status: 'pending' }],
    ['status stopped', { status: 'stopped' }],
    ['status failed', { status: 'failed' }],
    ['status unknown', { status: 'unknown' }],
    ['desired stopped(중지 중)', { desiredState: 'stopped' }],
    ['상태 아님 + url null', { status: 'pending', url: null }],
    ['token null + url null', { token: null, url: null }],
  ])('%s → not_ready', (_, patch) => {
    const detail = { ...ready, ...patch };
    expect(notebookUrlProblem(detail)).toBe('not_ready');
    expect(buildNotebookUrl(detail)).toBeNull();
  });

  it.each<[string, string | null]>([
    ['url null', null],
    ['javascript:', 'javascript:alert(1)//'],
    ['상대 경로', '/lab/'],
    ['프로토콜 상대', '//evil.example.com/'],
    ['ftp', 'ftp://w1.example.com/'],
  ])('%s → invalid_url', (_, url) => {
    const detail = { ...ready, url };
    expect(notebookUrlProblem(detail)).toBe('invalid_url');
    expect(buildNotebookUrl(detail)).toBeNull();
  });
});
