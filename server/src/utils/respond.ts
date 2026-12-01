import type { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export function ok<T>(
  res: Response,
  data: T,
  meta?: PaginationMeta,
  statusCode = 200
): Response {
  if (meta) {
    return res.status(statusCode).json({ data, meta });
  }
  return res.status(statusCode).json({ data });
}

export function fail(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  fields: Record<string, string> = {}
): Response {
  return res.status(statusCode).json({
    error: {
      code,
      message,
      fields
    }
  });
}
