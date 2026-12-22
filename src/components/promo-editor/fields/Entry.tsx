'use client';

import { isObj } from '@/lib/promoEditor/docModel';
import type { JsonPath, JsonValue } from '@/lib/promoEditor/types';
import ArrayField from './ArrayField';
import ObjectField from './ObjectField';
import ScalarField from './ScalarField';

type Props = {
  k: string;
  value: JsonValue | undefined;
  path: JsonPath;
  depth: number;
  onAddField?: (path: JsonPath) => void;
  /** ключи родителя по порядку — для клавиатурной перестановки грипа (Alt+↑/↓) */
  siblings?: (string | number)[];
};

/** Выбор контроллера по типу значения — порт renderEntry из прототипа. */
export default function Entry({ k, value, path, depth, onAddField, siblings }: Props) {
  if (value === undefined) return null;
  if (Array.isArray(value)) {
    return <ArrayField k={k} value={value} path={path} depth={depth} onAddField={onAddField} parentKeys={siblings} />;
  }
  if (isObj(value)) {
    return <ObjectField k={k} value={value} path={path} depth={depth} onAddField={onAddField} parentKeys={siblings} />;
  }
  return <ScalarField k={k} value={value} path={path} parentKeys={siblings} />;
}
