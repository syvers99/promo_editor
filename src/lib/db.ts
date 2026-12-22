import 'server-only';

/**
 * Фасад: держит `server-only`-гард для продакшн-импортов (`@/lib/db`), а сама реализация —
 * в `dbCore.ts` (тот же модуль без гарда импортируют unit-тесты БД через `node --test`:
 * `server-only` бросает при import в чистом Node).
 */
export * from './dbCore';
