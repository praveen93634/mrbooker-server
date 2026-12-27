import { Router } from 'express';
import { authenticate } from '../../http/middleware/authenticate.js';
import { authorize } from '../../http/middleware/authorize.js';
import {
  addEmployee,
  getEmployee,
  getEmployees,
  removeEmployee,
  setEmployeeLocation,
  setEmployeePushToken,
  setEmployeeStatus,
} from './employee.controller.js';

export const employeeRouter = Router();

employeeRouter.use(authenticate);

employeeRouter.post('/', authorize('employees', 'create'), addEmployee);
employeeRouter.get('/', authorize('employees', 'read'), getEmployees);
employeeRouter.get('/:id', authorize('employees', 'read'), getEmployee);
employeeRouter.patch('/:id/status', authorize('employees', 'edit'), setEmployeeStatus);
employeeRouter.patch('/:id/location', authorize('employees', 'edit'), setEmployeeLocation);
employeeRouter.patch('/:id/push-token', authorize('employees', 'edit'), setEmployeePushToken);
employeeRouter.delete('/:id', authorize('employees', 'delete'), removeEmployee);
