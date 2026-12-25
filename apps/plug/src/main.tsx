import './instrument';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initPlugNative, settlePlugAuth } from './authClient';
import './icons.css';
import './index.css';

if (localStorage.getItem('plug-theme') === 'dark') document.documentElement.classList.add('dark');

const PLUG_AUTH_STARTUP_MS = navigator.onLine ? 5000 : 500;
await Promise.race([
  settlePlugAuth(),
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, PLUG_AUTH_STARTUP_MS);
  }),
]);

void initPlugNative();

createRoot(document.getElementById('root')!).render(<App />);
