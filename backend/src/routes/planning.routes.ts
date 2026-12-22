import { Router, type Response } from 'express';
import { authenticateToken, type AuthRequest } from '../middleware/auth.middleware';
import { PlanningCalculateSchema } from '../schemas/planning.schemas';
import { calculatePlanningForUser } from '../services/planning.service';
import { AppError } from '../utils/errors';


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
          message: 'Invalid planning calculation parameters',
          details: parsed.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Unable to determine user from token',
        });
        return;
      }

      const result = await calculatePlanningForUser(userId, parsed.data);
      res.status(200).json(result);
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.status).json({
          error: error.code ?? 'INVALID_PLANNING_PARAMETERS',
          message: error.message,
        });
        return;
      }
      console.error('[POST /api/planning/calculate] error:', error);
      res.status(500).json({
        error: 'PLANNING_CALCULATION_FAILED',
        message: 'Planning calculation failed',
      });
    }
  },
);

export default planningRouter;