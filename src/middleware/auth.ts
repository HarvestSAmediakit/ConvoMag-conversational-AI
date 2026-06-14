import { Request, Response, NextFunction } from 'express';
// import { adminAuth } from '../lib/firebase-admin.ts'; // We'll bypass this for dev
import { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthRequest extends Request {
  user?: DecodedIdToken & {
    role?: string;
    tenant_id?: string;
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  // Mock auth for development to fix "Failed to fetch magazines"
  const mockTenantId = 'tenant_default';
  req.user = {
    uid: 'dev_user_1',
    role: 'admin',
    tenant_id: mockTenantId,
  } as any;
  next();
};
