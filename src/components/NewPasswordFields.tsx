import { isPasswordLongEnough } from '@/services/vault';
import { strings } from '@/strings';
import { PasswordField } from './ui';

export interface NewPassword {
  password: string;
  repeated: string;
}

export const isNewPasswordValid = ({ password, repeated }: NewPassword) => isPasswordLongEnough(password) && password === repeated;

export function NewPasswordFields({ label, value, onChange }: { label: string; value: NewPassword; onChange: (value: NewPassword) => void }) {
  const { password, repeated } = value;
  const hint = password && !isPasswordLongEnough(password) ? strings.password.tooShort : repeated && repeated !== password ? strings.password.different : null;
  return (
    <>
      <PasswordField isNew label={label} value={password} onChange={(next) => onChange({ ...value, password: next })} />
      <PasswordField isNew label={strings.password.repeat} value={repeated} onChange={(next) => onChange({ ...value, repeated: next })} />
      {hint && <p role="status">{hint}</p>}
    </>
  );
}
