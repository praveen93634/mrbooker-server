import { Resend } from 'resend';
import { env } from '../config/env.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSendResult {
  sent: boolean;
  externalId?: string;
  error?: string;
}

let cachedResend: Resend | null | undefined;

const getResendClient = (): Resend | null => {
  if (cachedResend !== undefined) {
    return cachedResend;
  }

  if (!env.RESEND_API_KEY) {
    cachedResend = null;
    return null;
  }

  cachedResend = new Resend(env.RESEND_API_KEY);
  return cachedResend;
};

/** Sends a transactional email via Resend without throwing on delivery failure. */
export const sendResendEmail = async ({
  to,
  subject,
  text,
  html,
}: SendEmailInput): Promise<EmailSendResult> => {
  const client = getResendClient();
  if (!client) {
    return {
      sent: false,
      error: 'Resend API key missing (set RESEND_API_KEY in .env)',
    };
  }

  try {
    const response = await client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });

    if (response.error) {
      return {
        sent: false,
        error: response.error.message || 'Resend rejected email request',
      };
    }

    return {
      sent: true,
      externalId: response.data?.id,
    };
  } catch (error) {
    return {
      sent: false,
      error: error instanceof Error ? error.message : 'Unknown Resend delivery error',
    };
  }
};
