import { useState } from 'react';
import { Box, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ApprovalStatus } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { useOpsQrDecisionMutation } from '../../api/opsApi';
import { useRun } from './ui';

/** Verify / reject a merchant QR. Verification means the admin confirmed the QR really pays this merchant. */
export function QrActions({ id, merchantName, status }: { id: string; merchantName: string; status: ApprovalStatus }) {
  const { t } = useTranslation('admin');
  const [decide, { isLoading }] = useOpsQrDecisionMutation();
  const run = useRun();
  const [dialog, setDialog] = useState<null | 'APPROVED' | 'REJECTED'>(null);
  return (
    <Box className="flex flex-wrap gap-1">
      {status !== 'APPROVED' && (
        <Button size="small" variant="contained" disabled={isLoading} onClick={() => setDialog('APPROVED')}>
          {t('approvals.verifyQr')}
        </Button>
      )}
      {status !== 'REJECTED' && (
        <Button size="small" variant="outlined" color="error" disabled={isLoading} onClick={() => setDialog('REJECTED')}>
          {t('common.reject')}
        </Button>
      )}
      <ConfirmationDialog
        open={dialog === 'APPROVED'}
        title={t('approvals.verifyQrTitle', { name: merchantName })}
        body={t('approvals.verifyQrBody')}
        confirmLabel={t('approvals.verifyQr')}
        loading={isLoading}
        onConfirm={() => void run(() => decide({ id, decision: 'APPROVED' }).unwrap(), t('approvals.qrVerified')).then((ok) => ok && setDialog(null))}
        onClose={() => setDialog(null)}
      />
      <ConfirmationDialog
        open={dialog === 'REJECTED'}
        title={t('approvals.rejectQrTitle', { name: merchantName })}
        body={t('approvals.rejectQrBody')}
        confirmLabel={t('common.reject')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={isLoading}
        onConfirm={(reason) => void run(() => decide({ id, decision: 'REJECTED', reason }).unwrap(), t('approvals.qrRejected')).then((ok) => ok && setDialog(null))}
        onClose={() => setDialog(null)}
      />
    </Box>
  );
}
