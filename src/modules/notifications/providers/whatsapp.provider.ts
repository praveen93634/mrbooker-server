import { logger } from '../../../utils/logger.js';
import { sendTwilioWhatsApp } from '../../../utils/twilio.js';
import type { NotificationProvider } from '../notification.types.js';

export const whatsappProvider: NotificationProvider = {
  channel: 'whatsapp',
  send: async ({ recipient, message }) => {
    const result = await sendTwilioWhatsApp(recipient, message);

    if (result.sent) {
      logger.info(
        {
          event: 'notification.whatsapp.sent',
          recipient,
          externalId: result.externalId,
        },
        'Twilio WhatsApp notification sent',
      );
    }

    return result;
  },
};
