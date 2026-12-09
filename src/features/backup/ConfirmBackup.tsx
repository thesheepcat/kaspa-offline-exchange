import { useState } from 'react';
import { useAction } from '@/components/hooks';
import { Button, Checkbox, describeError, Notice, Section } from '@/components/ui';
import { strings } from '@/strings';
import { BackupExport } from './BackupExport';

const t = strings.backup;

/** Exports a backup, then asks the user to confirm that it is saved. */
export function ConfirmBackup({ id, title, why, onConfirm }: { id: string; title: string; why: string; onConfirm: () => Promise<void> }) {
  const [created, setCreated] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction(describeError);
  return (
    <Section title={title}>
      <Notice kind="warning">{why}</Notice>
      <BackupExport id={id} onCreated={() => setCreated(true)} />
      {created && (
        <>
          <Checkbox label={t.confirmSaved} checked={saved} onChange={setSaved} />
          {error && <Notice kind="error">{error}</Notice>}
          <Button disabled={!saved || busy} onClick={() => run(onConfirm)}>
            {t.continue}
          </Button>
        </>
      )}
    </Section>
  );
}
