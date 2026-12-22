'use client';

import { useEffect, useState } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import { readTheme, subscribeTheme, toggleTheme, type Theme } from '@/lib/theme';

/**
 * Переключатель тёмной темы. До монтирования рисует light-иконку — SSR всегда
 * «светлый», поэтому hydration-mismatch нет; реальная тема читается в useEffect.
 * `variant: 'menu'` — пункт выпадающего меню шапки вместо отдельной кнопки.
 */
export default function ThemeToggle({ variant = 'header' }: { variant?: 'header' | 'menu' }) {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(readTheme());
    // смена темы в другой вкладке должна отражаться здесь
    return subscribeTheme(setTheme);
  }, []);

  const dark = theme === 'dark';
  const label = dark ? 'Светлая тема' : 'Тёмная тема';
  if (variant === 'menu') {
    return (
      <button type="button" role="menuitemcheckbox" className={dark ? 'pe-menu-item pe-menu-on' : 'pe-menu-item'} aria-checked={dark} onClick={() => setTheme(toggleTheme())} title={dark ? 'Вернуть светлую тему' : 'Включить тёмную тему'}>
        {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        <span className="min-w-0 flex-1">{label}</span>
        {dark && <Check className="h-4 w-4" />}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="pe-ghost-btn pe-theme-toggle"
      onClick={() => setTheme(toggleTheme())}
      aria-label={label}
      aria-pressed={dark}
      title={dark ? 'Вернуть светлую тему' : 'Включить тёмную тему'}
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
