import { logger } from '../../../utils/logger.js';
import { sendTwilioSms } from '../../../utils/twilio.js';
import type { NotificationProvider } from '../notification.types.js';

export const smsProvider: NotificationProvider = {
  channel: 'sms',
  send: async ({ recipient, message }) => {
    const result = await sendTwilioSms(recipient, message);

    if (result.sent) {
      logger.info(
        {
          event: 'notification.sms.sent',
          recipient,
          externalId: result.externalId,
        },
        'Twilio SMS notification sent',
      );
    }

    return result;
  },
};
