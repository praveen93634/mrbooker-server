import { logger } from '../../../utils/logger.js';
import { sendPushNotification } from '../../../utils/push.js';
import type { NotificationProvider } from '../notification.types.js';

export const pushProvider: NotificationProvider = {
  channel: 'push',
  send: async ({ recipient, subject, message, data }) => {
    const result = await sendPushNotification({
      token: recipient,
      title: subject ?? 'Mr. Booker Job Update',
      body: message,
      data,
    });

    if (result.sent) {
      logger.info(
        {
          event: 'notification.push.sent',
          title: subject,
          externalId: result.externalId,
        },
        'Technician mobile push notification sent',
      );
    }

    return result;
  },
};
