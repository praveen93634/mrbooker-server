import type { Response } from 'express';

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: unknown;
}

export interface SendResponseOptions<T = unknown> {
  statusCode: number;
  message: string;
  data?: T;
  errors?: unknown;
}

export const sendResponse = <T = unknown>(
  res: Response,
  { statusCode, message, data, errors }: SendResponseOptions<T>,
): Response<ApiResponse<T>> => {
  const payload: ApiResponse<T> = {
    success: statusCode >= 200 && statusCode < 300,
    message,
    ...(data !== undefined ? { data } : {}),
    ...(errors !== undefined ? { errors } : {}),
  };

  return res.status(statusCode).json(payload);
};
