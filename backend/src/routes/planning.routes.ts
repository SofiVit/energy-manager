import { Router, type Request, type Response } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { PlanningCalculateSchema } from '../schemas/planning.schemas';
import { calculatePlanningForUser } from '../services/planning.service';

type AuthRequest = Request & {
  user?: {
    userId?: string;
  };
};

export const planningRouter = Router();

planningRouter.post(
  '/calculate',
  authenticateToken,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const parsed = PlanningCalculateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Некоректні параметри розрахунку планування',
          details: parsed.error.issues,
        });
        return;
      }

      const userId = req.user?.userId;
      if (!userId) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Не вдалося визначити користувача з токена',
        });
        return;
      }

      const result = await calculatePlanningForUser(userId, parsed.data);
      res.status(200).json(result);
    } catch (error) {
      console.error('[POST /api/planning/calculate] error:', error);
      res.status(500).json({
        error: 'PLANNING_CALCULATION_FAILED',
        message: 'Помилка розрахунку планування',
      });
    }
  },
);

export default planningRouter;