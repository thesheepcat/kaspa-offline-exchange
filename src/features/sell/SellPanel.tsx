import { Notice } from '@/components/ui';
import { afterSellAction } from '@/core/states';
import type { SellRecord, SellState } from '@/core/types';
import { ConfirmBackup } from '@/features/backup/ConfirmBackup';
import { Steps } from '@/features/exchange/Steps';
import { strings } from '@/strings';
import { Collect } from './Collect';
import { ContractDetails, ImportContract, TemporaryAddress } from './Contract';
import { modifySell } from './modifySell';
import { Checklist, Payout } from './Prepare';

const t = strings.sell;

/** How many steps are done. A lost exchange leaves this path. */
const DONE: Partial<Record<SellState, number>> = {
  DRAFT: 0,
  AWAITING_CONTRACT: 1,
  IMPORTED: 3,
  READY: 4,
  SECRET_VERIFIED: 5,
  REDEEM_SUBMITTED: 5,
  REDEEMED: 6,
};

/** B's side of an exchange: the progress and the next action. */
export function SellPanel({ record }: { record: SellRecord }) {
  const { id, state } = record;
  const done = DONE[state];
  const isPreparing = state === 'IMPORTED' || state === 'READY';
  const isCollecting = state === 'SECRET_VERIFIED' || state === 'REDEEM_SUBMITTED';
  const confirmFirst = () =>
    modifySell(id, (current) => ({ ...current, backupConfirmed: true, state: afterSellAction(current.state, 'confirmBackup') }));
  const confirmNew = () => modifySell(id, (current) => ({ ...current, backupConfirmed: true }));
  return (
    <>
      {done !== undefined && <Steps steps={t.steps} done={done} />}
      {state === 'DRAFT' && <ConfirmBackup id={id} title={t.backupTitle} why={t.backupWhy} onConfirm={confirmFirst} />}
      {state === 'AWAITING_CONTRACT' && (
        <>
          <TemporaryAddress record={record} />
          <ImportContract record={record} />
        </>
      )}
      {isPreparing && (
        <>
          <Checklist record={record} />
          <Payout record={record} />
          <ContractDetails record={record} />
        </>
      )}
      {isCollecting && <Collect record={record} />}
      {(isPreparing || isCollecting) && !record.backupConfirmed && (
        // The key starts again when the secret arrives: a text made before does not contain it.
        <ConfirmBackup key={isCollecting ? 'secret' : 'contract'} id={id} title={t.newBackupTitle} why={isCollecting ? t.newBackupSecret : t.newBackupContract} onConfirm={confirmNew} />
      )}
      {state === 'REDEEMED' && <Notice kind="info">{t.redeemed}</Notice>}
      {state === 'LOST' && <Notice kind="info">{t.lost}</Notice>}
    </>
  );
}
