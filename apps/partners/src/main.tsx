import './instrument';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app';
import { settleAuth } from './lib/auth';
import { applyTheme } from './lib/device';
import { keepApp } from './lib/keepApp';
import { SessionProvider } from './lib/session';
import { ToastHost } from './ui/overlay';

applyTheme(); keepApp();
void settleAuth().finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><ToastHost><SessionProvider><App /></SessionProvider></ToastHost></BrowserRouter></StrictMode>);
});
