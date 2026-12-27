import twilio, { type Twilio } from 'twilio';
import { env } from '../config/env.js';

export interface TwilioSendResult {
  sent: boolean;
  externalId?: string;
  error?: string;
}

let cachedClient: Twilio | null | undefined;

const getTwilioClient = (): Twilio | null => {
  if (cachedClient !== undefined) {
    return cachedClient;
  }

  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_API_KEY && env.TWILIO_API_SECRET) {
    cachedClient = twilio(env.TWILIO_API_KEY, env.TWILIO_API_SECRET, {
      accountSid: env.TWILIO_ACCOUNT_SID,
    });
    return cachedClient;
  }

  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN) {
    cachedClient = twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    return cachedClient;
  }

  cachedClient = null;
  return null;
};

/** Converts local phone numbers into E.164 format expected by Twilio. */
export const toE164Phone = (
  rawPhone: string,
  defaultCountryCode = env.DEFAULT_PHONE_COUNTRY_CODE,
): string => {
  const cleaned = rawPhone.trim().replace(/[\s\-().]+/g, '');
  if (cleaned.startsWith('whatsapp:')) {
    return toE164Phone(cleaned.slice('whatsapp:'.length), defaultCountryCode);
  }
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (cleaned.startsWith('00')) {
    return `+${cleaned.slice(2)}`;
  }

  const normalizedCountry = defaultCountryCode.startsWith('+')
    ? defaultCountryCode
    : `+${defaultCountryCode}`;
  const digitsOnly = cleaned.replace(/^0+/, '');

  if (
    normalizedCountry === '+91' &&
    digitsOnly.length === 12 &&
    digitsOnly.startsWith('91')
  ) {
    return `+${digitsOnly}`;
  }

  return `${normalizedCountry}${digitsOnly}`;
};

const toWhatsAppAddress = (phoneOrAddress: string): string =>
  `whatsapp:${toE164Phone(phoneOrAddress)}`;

const formatTwilioError = (error: unknown): string => {
  if (error instanceof Error) {
    const code =
      'code' in error && typeof error.code === 'number' ? ` (${error.code})` : '';
    return `${error.message}${code}`;
  }

  return 'Unknown Twilio delivery error';
};

export const sendTwilioSms = async (
  recipientPhone: string,
  body: string,
): Promise<TwilioSendResult> => {
  const client = getTwilioClient();
  if (!client) {
    return {
      sent: false,
      error:
        'Twilio credentials missing (set TWILIO_ACCOUNT_SID + TWILIO_API_KEY/SECRET or TWILIO_AUTH_TOKEN)',
    };
  }

  if (!env.TWILIO_MESSAGING_SERVICE_SID && !env.TWILIO_SMS_FROM) {
    return {
      sent: false,
      error:
        'Twilio SMS sender missing (set TWILIO_SMS_FROM or TWILIO_MESSAGING_SERVICE_SID in .env)',
    };
  }

  try {
    const to = toE164Phone(recipientPhone);
    const created = await client.messages.create({
      to,
      body,
      ...(env.TWILIO_MESSAGING_SERVICE_SID
        ? { messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID }
        : { from: toE164Phone(env.TWILIO_SMS_FROM!) }),
    });

    return { sent: true, externalId: created.sid };
  } catch (error) {
    return { sent: false, error: formatTwilioError(error) };
  }
};

export const sendTwilioWhatsApp = async (
  recipientPhone: string,
  body: string,
): Promise<TwilioSendResult> => {
  const client = getTwilioClient();
  if (!client) {
    return {
      sent: false,
      error:
        'Twilio credentials missing (set TWILIO_ACCOUNT_SID + TWILIO_API_KEY/SECRET or TWILIO_AUTH_TOKEN)',
    };
  }

  if (!env.TWILIO_WHATSAPP_FROM) {
    return {
      sent: false,
      error: 'Twilio WhatsApp sender missing (set TWILIO_WHATSAPP_FROM in .env)',
    };
  }

  try {
    const created = await client.messages.create({
      from: toWhatsAppAddress(env.TWILIO_WHATSAPP_FROM),
      to: toWhatsAppAddress(recipientPhone),
      body,
    });

    return { sent: true, externalId: created.sid };
  } catch (error) {
    return { sent: false, error: formatTwilioError(error) };
  }
};
