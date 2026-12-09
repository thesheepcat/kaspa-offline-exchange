import type { Settings } from '@/core/settings';

export function applyTheme(theme: Settings['theme']): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}
