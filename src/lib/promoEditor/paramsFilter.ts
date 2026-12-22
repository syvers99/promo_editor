import type { SectionLayout } from './layoutView.ts';

export type FilterPromoSectionsOptions<K extends string> = {
  query: string;
  showEmptySections: boolean;
  layoutEditMode: boolean;
  labelOf: (key: K) => string;
  hintOf: (key: K) => string;
};

/**
 * Фильтрует разделы и поля экрана «Параметры промоакции».
 * Регистронезависимый поиск по `label`, `key`, `hint` и `section.title`.
 * При совпадении названия раздела показывает все поля этого раздела.
 */
export function filterPromoSections<K extends string>(
  sections: readonly SectionLayout<K>[],
  options: FilterPromoSectionsOptions<K>,
): SectionLayout<K>[] {
  const q = options.query.trim().toLowerCase();
  const showEmpty = options.layoutEditMode || options.showEmptySections;

  if (!q) {
    return showEmpty
      ? sections.map((s) => ({ ...s, keys: [...s.keys] }))
      : sections.filter((s) => s.keys.length > 0).map((s) => ({ ...s, keys: [...s.keys] }));
  }

  const result: SectionLayout<K>[] = [];
  for (const sec of sections) {
    const titleMatches = sec.title.toLowerCase().includes(q);
    if (titleMatches) {
      if (sec.keys.length > 0 || showEmpty) {
        result.push({ ...sec, keys: [...sec.keys] });
      }
      continue;
    }

    const matchedKeys = sec.keys.filter((key) => {
      const label = options.labelOf(key).toLowerCase();
      const hint = options.hintOf(key).toLowerCase();
      return label.includes(q) || key.toLowerCase().includes(q) || hint.includes(q);
    });

    if (matchedKeys.length > 0) {
      result.push({ ...sec, keys: matchedKeys });
    }
  }
  return result;
}
