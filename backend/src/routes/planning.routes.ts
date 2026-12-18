import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { authenticateToken, type AuthRequest } from '../middleware/auth.middleware.js';
import { planningCalculateSchema } from '../schemas/planning.schemas.js';
import { calculatePlanningForUser } from '../services/planning.service.js';

const router = Router();

router.post(
  '/calculate',
  authenticateToken,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = planningCalculateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid planning parameters',
          details: parsed.error.flatten(),
        });
        return;
      }

      const result = await calculatePlanningForUser(req.user!.id, parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;