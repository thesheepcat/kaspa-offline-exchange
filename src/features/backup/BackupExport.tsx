import { useState } from 'react';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { Button, CopyButton, Notice, ReadOnlyText } from '@/components/ui';
import { exchanges } from '@/services/app';
import { exportFile, isAndroid, isShareCancelled } from '@/services/platform';
import { strings } from '@/strings';

const t = strings.backup;

export function BackupExport({ id, onCreated }: { id: string; onCreated?: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const create = async (password: string) => {
    const backup = await exchanges.exportBackup(id, password);
    if (backup === null) return strings.password.wrong;
    setText(backup);
    onCreated?.();
    return null;
  };
  const save = () => {
    setFailed(false);
    exportFile(`kox-backup-${id.slice(0, 8)}.txt`, text!).catch((error: unknown) => {
      if (!isShareCancelled(error)) setFailed(true);
    });
  };

  if (text === null) {
    return (
      <>
        <p>{t.intro}</p>
        <PasswordPrompt action={t.create} onSubmit={create} />
      </>
    );
  }
  return (
    <>
      <ReadOnlyText label={t.text} text={text} />
      <div className="flex flex-wrap gap-3">
        <Button onClick={save}>{isAndroid ? t.share : t.save}</Button>
        <CopyButton text={text} />
      </div>
      {failed && <Notice kind="error">{t.exportFailed}</Notice>}
      <Notice kind="info">{t.keepSafe}</Notice>
    </>
  );
}
