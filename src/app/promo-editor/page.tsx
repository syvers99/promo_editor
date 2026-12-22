import type { Metadata } from 'next';
import PromoEditor from '@/components/promo-editor/PromoEditor';
import ResumeScreen from '@/components/promo-editor/ResumeScreen';
import { readAllLayouts } from '@/lib/promoEditor/layoutServer';
import { parseSession } from '@/lib/promoEditor/sessionUrl';

export const metadata: Metadata = {
  title: 'Редактор JSON промоакции — TOPGEAR',
  description: 'Сервис формирования JSON-документа промоакции и сохранения её в базу promotions.',
};

// стартовый вид читается из БД на каждый запрос — страница не должна попадать в статический prerender
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Next 15 отдаёт `searchParams` обещанием, а повторяющийся параметр — массивом. Сводим к одному
 * значению (как это делает роутер) и отдаём разбор адресам: `parseSession` принимает только
 * `URLSearchParams`, чтобы «забытый await» был виден на typecheck, а не превращался в `[object Object]`.
 */
function toParams(raw: SearchParams): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    sp.set(key, Array.isArray(value) ? value[0] ?? '' : value);
  }
  return sp;
}

export default async function PromoEditorPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // адрес — источник правды о сеансе (ТЗ §1 контракт 1): промоакция известна до первого рендера
  const session = parseSession(toParams(await searchParams));
  // «голый» адрес — экран возврата (§3): редактор не монтируется вовсе, иначе первая отрисовка показала
  // бы шаблонный документ «пока думаем», а стартовый вид читался бы для объекта, которого нет
  if (session.mode === 'none') return <ResumeScreen />;
  // `key` по объекту здесь сознательно нет: remount убил бы подтверждение смены промоакции (§5, §8.4) —
  // экземпляр живёт через смену объекта, а контекст пересобирает `startSession` тем же путём,
  // что и холодный старт. Серверный снимок вида читается на каждый запрос, но дальше его идентичность
  // редактора не волнует: роутер перезапускает серверную компоненту на каждой записи адреса.
  return <PromoEditor session={session} initialLayouts={readAllLayouts()} />;
}
