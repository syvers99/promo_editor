/** Псевдо-экраны редактора: это не ключи JSON-документа, а служебные страницы. */
export const OVERVIEW = '__overview';
export const PARAMS = '__params';
export const SAVE = '__save';

/** Служебный экран (не раздел документа) — для него нет среза «JSON страницы». */
export function isServiceScreen(id: string): boolean {
  return id === PARAMS || id === SAVE;
}
