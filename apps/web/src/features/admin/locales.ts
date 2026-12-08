import { shellLocales } from './i18n/shell';
import { coreLocales } from './i18n/core';
import { opsLocales } from './i18n/ops';

/**
 * admin namespace (useTranslation('admin')). Split by area so each part stays readable:
 *   i18n/shell.ts – nav + common, i18n/core.ts – insights/money/governance pages, i18n/ops.ts – operations, catalogue, support.
 * Top-level keys never overlap between the parts. Keep en and kn keys in sync.
 */
export const adminLocales = {
  en: { ...shellLocales.en, ...coreLocales.en, ...opsLocales.en },
  kn: { ...shellLocales.kn, ...coreLocales.kn, ...opsLocales.kn },
};
