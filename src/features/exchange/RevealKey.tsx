import { useCallback, useState } from 'react';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { Button, CopyButton, Notice } from '@/components/ui';
import { useAutoHide } from '@/components/useAutoHide';
import { exchanges, vault } from '@/services/app';
import { strings } from '@/strings';

const t = strings.key;

export function RevealKey({ id }: { id: string }) {
  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const hide = useCallback(() => setPrivateKey(null), []);
  useAutoHide(privateKey !== null, hide);

  const reveal = async (password: string) => {
    if (!(await vault.verifyPassword(password))) return strings.password.wrong;
    setPrivateKey((await exchanges.getPrivate(id)).privateKey);
    return null;
  };

  return (
    <>
      <Notice kind="warning">
        <p>{t.warning}</p>
        <p>{t.never}</p>
      </Notice>
      {privateKey === null ? (
        <PasswordPrompt action={t.reveal} onSubmit={reveal} />
      ) : (
        <>
          <p data-testid="private-key" className="font-mono break-all select-text">
            {privateKey}
          </p>
          <div className="flex flex-wrap gap-3">
            <CopyButton text={privateKey} />
            <Button onClick={hide}>{t.hide}</Button>
          </div>
        </>
      )}
    </>
  );
}
