import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './state';
import { Crash } from './ui/crash';
import { installFieldChecks } from './ui/motion';
import './styles.css';

installFieldChecks();

// Numbers are replaced, not edited: focusing an amount selects it, so typing starts fresh.
document.addEventListener('focusin', (ev) => {
  const t = ev.target;
  if (t instanceof HTMLInputElement && !t.readOnly && !t.disabled && (t.inputMode === 'decimal' || t.inputMode === 'numeric' || t.type === 'number')) {
    setTimeout(() => document.activeElement === t && t.select(), 0);
  }
});

// Opens without a connection too (src/sw.js). Needs https, or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Crash>
      <AppProvider>
        <App />
      </AppProvider>
    </Crash>
  </StrictMode>,
);
