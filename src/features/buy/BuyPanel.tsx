import { Notice } from '@/components/ui';
import { afterBuyAction } from '@/core/states';
import type { BuyRecord, BuyState } from '@/core/types';
import { ConfirmBackup } from '@/features/backup/ConfirmBackup';
import { Steps } from '@/features/exchange/Steps';
import { strings } from '@/strings';
import { Payment } from './Funding';
import { Meet, ShareContract } from './Meeting';
import { modifyBuy } from './modifyBuy';
import { ExtraPayments, Refund } from './Refund';

const t = strings.buy;

/** How many steps are done. Refunds and cancelled exchanges leave this path. */
const DONE: Partial<Record<BuyState, number>> = { DRAFT: 0, AWAITING_FUNDS: 1, FUNDED: 2, SECRET_REVEALED: 4, REDEEMED: 5 };

/** A's side of an exchange: the progress and the next action. */
export function BuyPanel({ record }: { record: BuyRecord }) {
  const { state } = record;
  const done = DONE[state];
  const confirmBackup = () =>
    modifyBuy(record.id, (current) => ({ ...current, backupConfirmed: true, state: afterBuyAction(current.state, 'confirmBackup') }));
  return (
    <>
      {done !== undefined && <Steps steps={t.steps} done={done} />}
      {state === 'DRAFT' && <ConfirmBackup id={record.id} title={t.backupTitle} why={t.backupWhy} onConfirm={confirmBackup} />}
      {state === 'AWAITING_FUNDS' && <Payment record={record} />}
      {state === 'FUNDED' && <ShareContract record={record} />}
      {(state === 'FUNDED' || state === 'SECRET_REVEALED') && <Meet record={record} />}
      {(state === 'REFUND_AVAILABLE' || state === 'REFUND_SUBMITTED') && <Refund record={record} />}
      {state === 'REDEEMED' && <Notice kind="info">{t.redeemed}</Notice>}
      {state === 'REFUNDED' && <Notice kind="info">{t.refunded}</Notice>}
      {state === 'CANCELLED' && <Notice kind="info">{t.cancelled}</Notice>}
      <ExtraPayments record={record} />
    </>
  );
}
