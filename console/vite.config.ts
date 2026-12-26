import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 테스트는 UTC 시간대에서 돈다. 화면은 한국 시간을 이름(Asia/Seoul)으로 정하므로, 개발자 맥(KST)에서
// 브라우저 시간대에 기대는 코드가 우연히 통과하지 않게 한다(048 PLAN). worker가 뜨기 전에 정한다.
if (process.env.VITEST) process.env.TZ = 'UTC';

// Vite 설정. vitest/config의 defineConfig를 써서 테스트 설정도 같은 파일에 둔다.
export default defineConfig({
  plugins: [react()],
  // 콘솔과 API는 같은 출처다(console/CLAUDE.md "API 출처"). 개발 서버는 /api를 백엔드로 넘긴다.
  server: {
    proxy: { '/api': 'http://localhost:8000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // .claude/(서브모듈)의 템플릿 테스트 파일을 잡지 않도록 대상 폴더를 한정한다.
    include: [
      'src/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
      'e2e/**/*.test.ts',
    ],
  },
});
