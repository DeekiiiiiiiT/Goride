import '../instrument';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app';
import { settleAuth } from './lib/auth';
import { applyLook } from './lib/device';
import { SessionProvider } from './lib/session';
import { ToastHost } from './ui/overlay';

applyLook();
// The file itself was opened, not its address.
if (!/^\/admin(\/|$)/.test(window.location.pathname)) window.history.replaceState({}, '', '/admin');
void settleAuth().finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter basename="/admin"><ToastHost><SessionProvider><App /></SessionProvider></ToastHost></BrowserRouter></StrictMode>);
});
