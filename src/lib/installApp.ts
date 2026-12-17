/**
 * One entry point for every "Download app" tap.
 *
 * The account menu and the welcome pop-up must behave identically: fire the
 * Meta Pixel custom event, open the browser's install sheet when it is
 * available, and fall back to written steps otherwise. Keeping that decision in
 * one place means the two surfaces can never drift apart.
 */

import { trackMetaCustom } from './metaPixel';
import { hasInstallPrompt, promptInstall } from './pwa';

export type InstallOutcome = 'prompted' | 'manual';

export async function startInstall(): Promise<InstallOutcome> {
  trackMetaCustom('DownloadAppClick');

  // iOS Safari never fires `beforeinstallprompt`, and a browser that has
  // already been answered will not offer another: both go to the steps sheet.
  if (!hasInstallPrompt()) return 'manual';

  const result = await promptInstall();
  return result === 'unavailable' ? 'manual' : 'prompted';
}
