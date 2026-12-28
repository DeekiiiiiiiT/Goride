import { Moon, Sun } from 'lucide-react';
import { usePortalTheme } from '../../hooks/usePortalTheme';
import { api } from '../../services/api';

export function ThemeToggle() {
  const { isDark, setDarkMode } = usePortalTheme();

  const handleToggle = () => {
    const next = !isDark;
    setDarkMode(next);
    void api.getPreferences()
      .catch(() => ({}))
      .then((prefs) => api.savePreferences({ ...(prefs || {}), darkMode: next }))
      .catch(() => {
        // Preference is still stored locally via applyPortalTheme
      });
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="dv-ico"
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {isDark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
    </button>
  );
}
