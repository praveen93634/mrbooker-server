import type { RequestHandler } from 'express';
import { sendResponse } from '../../utils/response.js';
import { formatZodIssues, idParamSchema } from '../../utils/validation.js';
import {
  createEmployeeSchema,
  listEmployeesQuerySchema,
  updateEmployeeLocationSchema,
  updateEmployeePushTokenSchema,
  updateEmployeeStatusSchema,
} from './employee.schema.js';
import {
  createEmployee,
  deleteEmployee,
  getEmployeeById,
  listEmployees,
  updateEmployeeLocation,
  updateEmployeePushToken,
  updateEmployeeStatus,
} from './employee.service.js';

const canAccessEmployeeRecord = (
  user: Express.Request['user'],
  targetEmployeeId: number,
): boolean => {
  if (!user) {
    return false;
  }

  if (user.role === 'admin') {
    return true;
  }

  return user.employeeId !== null && user.employeeId === targetEmployeeId;
};

export const addEmployee: RequestHandler = async (req, res) => {
  const parsedBody = createEmployeeSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const result = await createEmployee(parsedBody.data);

  if (result.outcome === 'email_conflict') {
    sendResponse(res, {
      statusCode: 409,
      message: 'An employee or user account with this email already exists',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 201,
    message: 'Employee added successfully',
    data: {
      ...result.employee,
      accountCreated: result.accountCreated,
    },
  });
};

export const getEmployees: RequestHandler = async (req, res) => {
  const parsedQuery = listEmployeesQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid query parameters',
      errors: formatZodIssues(parsedQuery.error.issues),
    });
    return;
  }

  if (req.user?.role === 'employee') {
    if (req.user.employeeId === null) {
      sendResponse(res, {
        statusCode: 200,
        message: 'Employees fetched successfully',
        data: [],
      });
      return;
    }

    const ownEmployee = await listEmployees(parsedQuery.data, req.user.employeeId);
    sendResponse(res, {
      statusCode: 200,
      message: 'Employees fetched successfully',
      data: ownEmployee,
    });
    return;
  }

  const employeeList = await listEmployees(parsedQuery.data);

  sendResponse(res, {
    statusCode: 200,
    message: 'Employees fetched successfully',
    data: employeeList,
  });
};

export const getEmployee: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid employee ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  if (!canAccessEmployeeRecord(req.user, parsedParams.data.id)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only view their own profile',
    });
    return;
  }

  const employee = await getEmployeeById(parsedParams.data.id);

  if (!employee) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Employee not found',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message: 'Employee fetched successfully',
    data: employee,
  });
};

export const setEmployeeStatus: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid employee ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  if (!canAccessEmployeeRecord(req.user, parsedParams.data.id)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only update their own status',
    });
    return;
  }

  const parsedBody = updateEmployeeStatusSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const updatedEmployee = await updateEmployeeStatus(
    parsedParams.data.id,
    parsedBody.data.isActive,
  );

  if (!updatedEmployee) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Employee not found',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message: 'Employee status updated successfully',
    data: updatedEmployee,
  });
};

export const setEmployeeLocation: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid employee ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  if (!canAccessEmployeeRecord(req.user, parsedParams.data.id)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only update their own location',
    });
    return;
  }

  const parsedBody = updateEmployeeLocationSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const updatedEmployee = await updateEmployeeLocation(
    parsedParams.data.id,
    parsedBody.data,
  );

  if (!updatedEmployee) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Employee not found',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message: 'Employee location updated successfully',
    data: updatedEmployee,
  });
};

export const setEmployeePushToken: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid employee ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  if (!canAccessEmployeeRecord(req.user, parsedParams.data.id)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only update their own push token',
    });
    return;
  }

  const parsedBody = updateEmployeePushTokenSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const updatedEmployee = await updateEmployeePushToken(
    parsedParams.data.id,
    parsedBody.data,
  );

  if (!updatedEmployee) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Employee not found',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message:
      updatedEmployee.pushToken !== null
        ? 'Employee push token registered successfully'
        : 'Employee push token cleared successfully',
    data: updatedEmployee,
  });
};

export const removeEmployee: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid employee ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const result = await deleteEmployee(parsedParams.data.id);

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, {
        statusCode: 404,
        message: 'Employee not found',
      });
      return;
    case 'deactivated':
      sendResponse(res, {
        statusCode: 200,
        message: 'Employee deactivated because they have existing appointments',
        data: {
          action: 'deactivated',
          employee: result.employee,
        },
      });
      return;
    case 'deleted':
      sendResponse(res, {
        statusCode: 200,
        message: 'Employee deleted successfully',
        data: {
          action: 'deleted',
          employee: result.employee,
        },
      });
      return;
  }
};
