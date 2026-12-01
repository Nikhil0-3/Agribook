import type { Request } from 'express';
import { z } from 'zod';
import type { PaginationMeta } from './respond.js';

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20)
});

export interface ParsedPagination {
  page: number;
  limit: number;
  skip: number;
}

export function parsePagination(req: Request): ParsedPagination {
  const parsed = paginationQuerySchema.parse({
    page: req.query.page,
    limit: req.query.limit
  });
  return {
    page: parsed.page,
    limit: parsed.limit,
    skip: (parsed.page - 1) * parsed.limit
  };
}

export function buildMeta(page: number, limit: number, total: number): PaginationMeta {
  return { page, limit, total };
}

export function parseDateInput(value: string): Date {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00.000Z`);
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid date');
  }
  return d;
}
