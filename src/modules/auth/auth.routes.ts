import { Router } from 'express';
import { authenticate } from '../../http/middleware/authenticate.js';
import {
  getCurrentUser,
  issueToken,
  login,
  logout,
  refresh,
} from './auth.controller.js';

export const authRouter = Router();

authRouter.post('/login', login);
authRouter.post('/token', issueToken);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', authenticate, logout);
authRouter.get('/me', authenticate, getCurrentUser);
