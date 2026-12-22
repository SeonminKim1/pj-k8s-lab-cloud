import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// 글꼴 → 디자인 값 → 전역 기본값 순서로 불러온다(뒤가 앞의 값을 쓴다).
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles/tokens.css';
import './index.css';
import { App } from './App';

// 엔트리포인트: index.html의 #root에 앱을 붙인다.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
