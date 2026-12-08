import { Box, Tab, Tabs } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';
import { useListParams } from '../hooks/useListParams';
import { CouponsTab, PromotionsTab } from '../components/ops/MarketingTabs';

type TabKey = 'coupons' | 'promotions';

export default function MarketingPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const tab = (lp.get('tab') as TabKey | undefined) ?? 'coupons';
  return (
    <Box>
      <PageHeader title={t('nav.marketing')} subtitle={t('marketing.subtitle')} />
      <Tabs value={tab} onChange={(_, v: TabKey) => lp.set({ tab: v === 'coupons' ? undefined : v, q: undefined, state: undefined, placement: undefined })} sx={{ mb: 2 }}>
        <Tab value="coupons" label={t('marketing.tabs.coupons')} />
        <Tab value="promotions" label={t('marketing.tabs.promotions')} />
      </Tabs>
      {tab === 'coupons' ? <CouponsTab lp={lp} /> : <PromotionsTab lp={lp} />}
    </Box>
  );
}
