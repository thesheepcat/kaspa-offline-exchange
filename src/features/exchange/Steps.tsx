import { Section } from '@/components/ui';
import { strings } from '@/strings';

const t = strings.exchange;

export function Steps({ steps, done }: { steps: readonly string[]; done: number }) {
  return (
    <Section title={t.progress}>
      <ol className="space-y-1">
        {steps.map((step, index) => (
          <li key={step} aria-current={index === done ? 'step' : undefined} className={index === done ? 'font-semibold' : 'text-sm'}>
            {index < done ? `✓ ${step} (${t.stepDone})` : `${index + 1}. ${step}`}
          </li>
        ))}
      </ol>
    </Section>
  );
}
