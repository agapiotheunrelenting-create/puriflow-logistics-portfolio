import { useAppStore, type ThemeMode } from '../state/appStore';

/* One tap, one change (the office, 28 September). The button used to step
 * through three settings — system, light, dark — and on a phone set to
 * light, "system" already looked light, so the first tap changed nothing
 * you could see and it took two. It now flips what is on the screen:
 * light to dark, dark to light. Until it is first tapped the app follows
 * the phone's own setting, as before. */
const prefersDark = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
export function shownTheme(theme: ThemeMode): 'light' | 'dark' {
  return theme === 'system' ? (prefersDark() ? 'dark' : 'light') : theme;
}

/** `header` sits on the dark header bar, so it tints from the header's own foreground rather
 * than the page surface tokens; `plain` is for screens without a header (the login screen). */
export function ThemeToggle({ variant = 'header' }: { variant?: 'header' | 'plain' }) {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const shown = shownTheme(theme);
  const next: ThemeMode = shown === 'dark' ? 'light' : 'dark';
  const label = shown === 'dark' ? 'Dark mode' : 'Light mode';

  const skin =
    variant === 'header'
      ? { border: '1px solid var(--pf-header-chip-line)', background: 'var(--pf-header-chip-bg)', color: 'var(--pf-header-ink)' }
      : { border: '1px solid var(--pf-border)', background: 'var(--pf-inset)', color: 'var(--pf-ink-2)' };

  return (
    <button
      className="no-print"
      data-testid="theme-toggle"
      data-theme-shown={shown}
      onClick={() => setTheme(next)}
      title={`${label} — tap for ${next} mode`}
      aria-label={`${label}. Switch to ${next} mode`}
      style={{ flexShrink: 0, minWidth: 44, minHeight: 44, borderRadius: 8, font: '500 17px Inter', cursor: 'pointer', ...skin }}
    >
      {shown === 'dark' ? '☾' : '☀'}
    </button>
  );
}
