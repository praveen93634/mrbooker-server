import { sendResendEmail } from '../../../utils/email.js';
import { logger } from '../../../utils/logger.js';
import type { NotificationProvider } from '../notification.types.js';

export const emailProvider: NotificationProvider = {
  channel: 'email',
  send: async ({ recipient, subject, message, html }) => {
    const result = await sendResendEmail({
      to: recipient,
      subject: subject ?? 'Mr. Booker Service Update',
      text: message,
      html,
    });

    if (result.sent) {
      logger.info(
        {
          event: 'notification.email.sent',
          recipient,
          subject,
          externalId: result.externalId,
        },
        'Resend email notification sent',
      );
    }

    return result;
  },
};
