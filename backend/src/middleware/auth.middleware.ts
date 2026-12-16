import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../db';
import { env } from '../config/env';
import { unauthorized } from '../utils/errors';

export interface AuthRequest extends Request {
  user?: { id: string };
}

const PayloadSchema = z.object({ userId: z.uuid(), pv: z.number().default(0) });

/** Версія пароля: час останньої зміни. Після зміни пароля старі токени не збігаються з нею. */
export const passwordVersion = (changedAt: Date | null): number => changedAt?.getTime() ?? 0;

export async function authenticateToken(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const [scheme, token] = header?.split(' ') ?? [];

  if (scheme !== 'Bearer' || !token) {
    return next(unauthorized('Потрібен токен авторизації'));
  }

  const invalid = () => next(unauthorized('Недійсний або прострочений токен'));

  let payload: z.infer<typeof PayloadSchema>;
  try {
    payload = PayloadSchema.parse(jwt.verify(token, env.JWT_SECRET));
  } catch {
    return invalid();
  }

  // Помилка БД тут не маскується під 401: Express 5 передасть її в errorHandler
  const { rows } = await pool.query('SELECT password_changed_at FROM users WHERE id = $1', [payload.userId]);
  if (rows.length === 0 || passwordVersion(rows[0].password_changed_at) !== payload.pv) return invalid();

  req.user = { id: payload.userId };
  next();
}
