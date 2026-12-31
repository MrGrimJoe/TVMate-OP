import { useEffect } from 'react';
import { useApp } from '../../context/AppContext';

const META_COLOR = { dark: '#0b0d10', light: '#f5f6f8' } as const;

/** Applies the chosen appearance to the page, follows the system setting when asked to, and remembers it for the next load. */
export function ThemeManager() {
  const { settings } = useApp();
  const choice = settings.theme ?? 'system';

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = choice === 'system' ? (media.matches ? 'dark' : 'light') : choice;
      document.documentElement.setAttribute('data-theme', resolved);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLOR[resolved]);
    };
    apply();
    try {
      localStorage.setItem('tvmate_theme', choice);
    } catch {
      // Private mode: the choice still applies for this visit.
    }
    if (choice !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [choice]);

  return null;
}
