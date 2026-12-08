import { Box, Tab, Tabs } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';
import { useListParams } from '../hooks/useListParams';
import { BrandsTab, CategoriesTab, ProductsTab } from '../components/ops/CatalogueTabs';

type TabKey = 'products' | 'categories' | 'brands';

/** Products, categories (with commission and GST rates) and brands. */
export default function CataloguePage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const tab = (lp.get('tab') as TabKey | undefined) ?? 'products';
  return (
    <Box>
      <PageHeader title={t('nav.catalogue')} subtitle={t('catalogue.subtitle')} />
      <Tabs
        value={tab}
        onChange={(_, v: TabKey) => lp.set({ tab: v === 'products' ? undefined : v, q: undefined, status: undefined, categoryId: undefined, local: undefined })}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 2 }}
      >
        <Tab value="products" label={t('catalogue.tabs.products')} />
        <Tab value="categories" label={t('catalogue.tabs.categories')} />
        <Tab value="brands" label={t('catalogue.tabs.brands')} />
      </Tabs>
      {tab === 'products' && <ProductsTab lp={lp} />}
      {tab === 'categories' && <CategoriesTab />}
      {tab === 'brands' && <BrandsTab lp={lp} />}
    </Box>
  );
}
