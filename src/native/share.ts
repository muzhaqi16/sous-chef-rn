import { Platform, Share, type ShareContent } from 'react-native';
import { logger } from '#utils/environment';

/**
 * iOS renders `url` as a rich preview, so text stays in `message` to avoid
 * showing the URL twice; Android ignores `url`, so it is folded into `message`.
 * Resolves whether it was shared: Android reports a dismissed sheet as shared.
 * Never throws, so a press handler can `void shareUrl(...)`.
 */
export async function shareUrl(
  url: string,
  message?: string,
): Promise<boolean> {
  const content: ShareContent =
    Platform.OS === 'ios'
      ? message
        ? { url, message }
        : { url }
      : { message: message ? `${message}\n${url}` : url };

  try {
    const { action } = await Share.share(content);
    return action === Share.sharedAction;
  } catch (error) {
    logger.error('Failed to open share sheet', error);
    return false;
  }
}
