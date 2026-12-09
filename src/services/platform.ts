import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const isAndroid = Capacitor.getPlatform() === 'android';

export async function copyText(text: string): Promise<void> {
  if (isAndroid) await Clipboard.write({ string: text });
  else await navigator.clipboard.writeText(text);
}

/** Android: opens the share sheet with a file. Desktop: opens the save dialog. Only for encrypted or public text. */
export async function exportFile(name: string, text: string): Promise<void> {
  if (isAndroid) {
    const { uri } = await Filesystem.writeFile({
      path: `backups/${name}`,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    await Share.share({ files: [uri] });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Android only: opens the share sheet with a text. Only for encrypted or public text. */
export const shareText = async (text: string): Promise<void> => void (await Share.share({ text }));

/** Closing the share sheet is not a failure. */
export const isShareCancelled = (error: unknown): boolean => /cancel/i.test(String(error));

/** Android's back button: one page back, or leave the app on the first page. */
export function handleBackButton(isFirstPage: () => boolean): void {
  if (!isAndroid) return;
  void App.addListener('backButton', () => {
    if (isFirstPage()) void App.minimizeApp();
    else history.back();
  });
}
