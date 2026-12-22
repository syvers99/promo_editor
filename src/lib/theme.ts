/**
 * Тема АРМ промо-редактора без зависимостей (next-themes в проекте нет).
 * Значение 'light' | 'dark' хранится в localStorage под `vibe:theme`;
 * тёмная тема — класс `dark` на <html>. По умолчанию — светлая: текущее
 * поведение приложения сохраняется, prefers-color-scheme не трогаем.
 */
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'vibe:theme';

export function readTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(t: Theme): void {
  document.documentElement.classList.toggle('dark', t === 'dark');
}

/** Запоминает выбор и возвращает новую тему (кнопка сама обновит состояние). */
export function toggleTheme(): Theme {
  const next: Theme = readTheme() === 'dark' ? 'light' : 'dark';
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    /* приватный режим: тема переключится только до перезагрузки */
  }
  applyTheme(next);
  return next;
}

/**
 * Инлайн-скрипт для <head> (render-ится в layout.tsx): ставит класс `dark`
 * до first paint — вспышки светлой темы при открытии нет.
 */
export const THEME_INIT_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)})==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

/** Синхронизация темы между вкладками (событие storage — только для соседних). Возвращает отписку. */
export function subscribeTheme(cb: (t: Theme) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY || e.key === null) cb(readTheme());
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
