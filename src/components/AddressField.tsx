import { useState } from 'react';
import { strings } from '@/strings';
import { QrScanner } from './QrScanner';
import { Button, Field } from './ui';

/** An address, pasted or scanned. */
export function AddressField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [scanning, setScanning] = useState(false);
  return (
    <div className="space-y-2">
      <Field label={label} value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" required />
      {scanning && (
        <QrScanner
          onResult={(text) => {
            setScanning(false);
            onChange(text.trim());
          }}
        />
      )}
      <Button kind="secondary" onClick={() => setScanning(!scanning)}>
        {scanning ? strings.scanner.close : strings.scanner.scan}
      </Button>
    </div>
  );
}
