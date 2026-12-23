import './instrument';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app';
import { appReturn, settleAuth } from './lib/auth';
import { applyTheme } from './lib/device';
import { keepApp } from './lib/keepApp';
import { phoneReady, startPhone } from './lib/phone';
import { pressBack } from './lib/phoneBack';
import { SessionProvider } from './lib/session';
import { bringBack } from './lib/waitingSales';
import { ToastHost } from './ui/overlay';

applyTheme(); keepApp();
const go = (path: string) => { window.dispatchEvent(new CustomEvent('partners-open-page', { detail: path })); };
void startPhone({ onReturn: appReturn, back: () => pressBack(go) }).then(() => Promise.all([settleAuth(), bringBack().catch(() => undefined)])).finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><ToastHost><SessionProvider><App /></SessionProvider></ToastHost></BrowserRouter></StrictMode>);
  phoneReady();
});
