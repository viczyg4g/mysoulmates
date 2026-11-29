import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../lib/theme';

/**
 * Sun / moon switch for the whole site.
 *
 * The icon names the theme it will switch to (a moon while the page is light),
 * sits at the same 44px touch size as the account menu beside it, and is the
 * only control that writes the theme — every other page just reads the tokens.
 */
export const ThemeToggle: React.FC<{ className?: string }> = ({ className }) => {
  const { theme, isDark, toggleTheme } = useTheme();
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={
        className ||
        'tap-target shrink-0 rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink'
      }
    >
      {/* Keyed so the icon settles in on each swap instead of hard-cutting. */}
      {isDark ? (
        <Sun key="sun" className="h-5 w-5 animate-settle" aria-hidden="true" />
      ) : (
        <Moon key="moon" className="h-5 w-5 animate-settle" aria-hidden="true" />
      )}
    </button>
  );
};
