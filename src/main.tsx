import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => undefined);
    });
  } else if (!import.meta.env.PROD) {
    // Ensure stale dev service workers from earlier previews are removed immediately
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => void reg.unregister());
    }).catch(() => undefined);
    if ('caches' in window) {
      caches.keys().then((keys) => {
        keys.forEach((key) => void caches.delete(key));
      }).catch(() => undefined);
    }
  }
}
