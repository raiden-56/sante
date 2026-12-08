import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { common } from './locales';
import { authLocales } from '@/features/auth/locales';
import { customerLocales } from '@/features/customer/locales';
import { retailerLocales } from '@/features/retailer/locales';
import { warehouseLocales } from '@/features/warehouse/locales';
import { deliveryLocales } from '@/features/delivery/locales';
import { adminLocales } from '@/features/admin/locales';
import { storage } from '@/shared/utils/storage';

/**
 * One namespace per feature (common, auth, customer, retailer, warehouse, delivery, admin).
 * Use: const { t } = useTranslation('customer'); t('cart.title')
 * Adding a language = adding a key to each feature's locales object.
 */
const namespaces = {
  common,
  auth: authLocales,
  customer: customerLocales,
  retailer: retailerLocales,
  warehouse: warehouseLocales,
  delivery: deliveryLocales,
  admin: adminLocales,
};

const resources: Record<string, Record<string, object>> = { en: {}, kn: {} };
for (const [ns, langs] of Object.entries(namespaces)) {
  resources.en![ns] = langs.en;
  resources.kn![ns] = langs.kn;
}

void i18n.use(initReactI18next).init({
  resources,
  lng: storage.get<string>('locale') ?? 'en',
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: Object.keys(namespaces),
  interpolation: { escapeValue: false },
  returnNull: false,
});

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

export default i18n;
