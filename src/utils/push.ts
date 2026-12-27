import { env } from '../config/env.js';

export interface PushSendInput {
  token: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushSendResult {
  sent: boolean;
  externalId?: string;
  error?: string;
}

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

const isExpoPushToken = (token: string): boolean =>
  token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken[');

/** Sends a mobile app push notification via Expo Push API when an Expo push token is registered. */
export const sendPushNotification = async ({
  token,
  title,
  body,
  data,
}: PushSendInput): Promise<PushSendResult> => {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return {
      sent: false,
      error: 'Technician mobile push token is not registered',
    };
  }

  if (!isExpoPushToken(trimmedToken)) {
    return {
      sent: false,
      error: 'Non-Expo push token provided; register an ExponentPushToken or configure FCM/APNs gateway',
    };
  }

  try {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (env.EXPO_ACCESS_TOKEN) {
      headers.authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
    }

    const response = await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: trimmedToken,
        title,
        body,
        sound: 'default',
        ...(data ? { data } : {}),
      }),
    });

    const payload = (await response.json()) as {
      data?: { status?: string; id?: string; message?: string };
      errors?: Array<{ message?: string }>;
    };

    if (!response.ok) {
      return {
        sent: false,
        error: payload.errors?.[0]?.message || `Expo Push API returned HTTP ${response.status}`,
      };
    }

    if (payload.data?.status === 'error') {
      return {
        sent: false,
        error: payload.data.message || 'Expo Push rejected notification',
      };
    }

    return {
      sent: true,
      externalId: payload.data?.id,
    };
  } catch (error) {
    return {
      sent: false,
      error: error instanceof Error ? error.message : 'Unknown push notification delivery error',
    };
  }
};
