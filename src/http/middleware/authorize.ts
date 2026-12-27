import type { RequestHandler } from 'express';
import {
  toPermissionCode,
  type RbacAction,
  type RbacModule,
} from '../../modules/rbac/rbac.constants.js';
import { sendResponse } from '../../utils/response.js';

export const authorize = (
  module: RbacModule,
  action: RbacAction,
): RequestHandler => {
  const requiredPermission = toPermissionCode(module, action);

  return (req, res, next) => {
    if (!req.user) {
      sendResponse(res, {
        statusCode: 401,
        message: 'Authentication required',
      });
      return;
    }

    if (!req.user.permissions.includes(requiredPermission)) {
      sendResponse(res, {
        statusCode: 403,
        message: `Forbidden: missing '${requiredPermission}' permission`,
      });
      return;
    }

    next();
  };
};
