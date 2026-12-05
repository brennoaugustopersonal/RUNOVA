import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Elemento #root não encontrado no documento');
}

createRoot(container!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

// A fonte de marca não compete com o bundle crítico: entra depois da primeira
// renderização e troca visualmente quando estiver disponível.
window.setTimeout(() => {
  if (!('FontFace' in window)) return;
  const brandFont = new FontFace(
    'Plus Jakarta Sans',
    "url('/fonts/plus-jakarta-sans-v12-latin.woff2') format('woff2')",
    { weight: '300 800', display: 'swap' }
  );
  void brandFont
    .load()
    .then((font) => document.fonts.add(font))
    .catch(() => {
      // Fallback tipográfico do sistema já está aplicado.
    });
}, 600);
