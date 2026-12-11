import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { api } from '../../services/api';

const STORAGE_KEY = 'preference_dark_mode';

function isDarkNow(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

/** Light / dark switch in the top bar. Same setting as Settings → Preferences → Dark Mode. */
export function ThemeToggleButton() {
  const [dark, setDark] = React.useState(isDarkNow);

  React.useEffect(() => {
    // Keep the icon right when Settings (or the first load) switches the theme.
    const obs = new MutationObserver(() => setDark(isDarkNow()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const toggle = () => {
    const next = !isDarkNow();
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem(STORAGE_KEY, String(next));
    setDark(next);
    // Save on the account too, keeping the other preferences as they are.
    void (async () => {
      try {
        const prefs = (await api.getPreferences()) ?? {};
        await api.savePreferences({ ...prefs, darkMode: next });
      } catch (err) {
        console.warn('[theme] could not save dark mode on the account', err);
      }
    })();
  };

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          aria-label={label}
          data-testid="theme-toggle"
          onClick={toggle}
        >
          {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
