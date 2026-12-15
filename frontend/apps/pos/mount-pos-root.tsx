import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PosApp } from './PosApp';

const rootEl = document.getElementById('pos-root');
if (rootEl) {
  flushSync(() => {
    createRoot(rootEl).render(<PosApp />);
  });
}
