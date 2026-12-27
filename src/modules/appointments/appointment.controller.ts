import type { RequestHandler } from 'express';
import { sendResponse } from '../../utils/response.js';
import { formatZodIssues, idParamSchema } from '../../utils/validation.js';
import {
  appointmentHistoryQuerySchema,
  arriveAppointmentSchema,
  availabilityQuerySchema,
  createAppointmentSchema,
  listByPhoneQuerySchema,
  rescheduleAppointmentSchema,
  trackingTokenParamSchema,
} from './appointment.schema.js';
import {
  arriveAppointment,
  cancelAppointment,
  checkAvailability,
  completeAppointment,
  createAppointment,
  getAppointmentById,
  getAppointmentTrackerByToken,
  listAdminAppointmentHistory,
  listAppointmentHistory,
  listAppointments,
  listAppointmentsByPhone,
  rescheduleAppointment,
  startAppointment,
  type AppointmentActorContext,
} from './appointment.service.js';

const buildRestActor = (
  req: Parameters<RequestHandler>[0],
  reason?: string,
): AppointmentActorContext => ({
  actorType: req.user?.role === 'employee' ? 'employee' : 'admin',
  actorUserId: req.user?.userId ?? null,
  actorEmployeeId: req.user?.employeeId ?? null,
  ...(reason ? { reason } : {}),
});

const requireAdminRole = (
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
): boolean => {
  if (req.user?.role === 'admin') {
    return true;
  }

  sendResponse(res, {
    statusCode: 403,
    message: 'Forbidden: only admins can perform this action',
  });
  return false;
};

export const getAvailability: RequestHandler = async (req, res) => {
  if (!requireAdminRole(req, res)) {
    return;
  }

  const parsedQuery = availabilityQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid availability query parameters',
      errors: formatZodIssues(parsedQuery.error.issues),
    });
    return;
  }

  const availability = await checkAvailability(parsedQuery.data);

  sendResponse(res, {
    statusCode: 200,
    message: availability.available
      ? 'Employees available for the requested slot'
      : 'No employees available for the requested slot',
    data: availability,
  });
};

export const getAppointmentsByPhone: RequestHandler = async (req, res) => {
  if (!requireAdminRole(req, res)) {
    return;
  }

  const parsedQuery = listByPhoneQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid query parameters',
      errors: formatZodIssues(parsedQuery.error.issues),
    });
    return;
  }

  const matchingAppointments = await listAppointmentsByPhone(
    parsedQuery.data.customerPhone,
    parsedQuery.data.activeOnly,
  );

  sendResponse(res, {
    statusCode: 200,
    message: 'Customer appointments fetched successfully',
    data: matchingAppointments,
  });
};

export const getMyAssignedAppointments: RequestHandler = async (req, res) => {
  if (!req.user || req.user.employeeId === null) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: this account is not linked to an employee profile',
    });
    return;
  }

  const assignedAppointments = await listAppointments(req.user.employeeId);

  sendResponse(res, {
    statusCode: 200,
    message: 'Assigned appointments fetched successfully',
    data: assignedAppointments,
  });
};

export const bookAppointment: RequestHandler = async (req, res) => {
  const parsedBody = createAppointmentSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const result = await createAppointment(parsedBody.data, buildRestActor(req));

  if (result.outcome === 'customer_not_found') {
    sendResponse(res, {
      statusCode: 404,
      message: 'Customer not found',
    });
    return;
  }

  if (result.outcome === 'no_availability') {
    sendResponse(res, {
      statusCode: 409,
      message: 'No employee is available for the requested service and time slot',
      data: {
        suggestedSlots: result.suggestedSlots,
      },
    });
    return;
  }

  if (result.outcome === 'idempotent_replay') {
    sendResponse(res, {
      statusCode: 200,
      message: 'Appointment already booked for this idempotency key',
      data: {
        appointment: result.appointment,
        notifications: result.notifications,
        replayed: true,
      },
    });
    return;
  }

  sendResponse(res, {
    statusCode: 201,
    message: 'Appointment booked successfully',
    data: {
      appointment: result.appointment,
      assignment: result.assignment,
      notifications: result.notifications,
      replayed: false,
    },
  });
};

export const getAppointments: RequestHandler = async (req, res) => {
  if (req.user?.role === 'employee') {
    if (req.user.employeeId === null) {
      sendResponse(res, {
        statusCode: 200,
        message: 'Assigned appointments fetched successfully',
        data: [],
      });
      return;
    }

    const assignedAppointments = await listAppointments(req.user.employeeId);
    sendResponse(res, {
      statusCode: 200,
      message: 'Assigned appointments fetched successfully',
      data: assignedAppointments,
    });
    return;
  }

  const appointmentList = await listAppointments();

  sendResponse(res, {
    statusCode: 200,
    message: 'Appointments fetched successfully',
    data: appointmentList,
  });
};

export const getAppointment: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const appointment = await getAppointmentById(parsedParams.data.id);

  if (!appointment) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Appointment not found',
    });
    return;
  }

  if (
    req.user?.role === 'employee' &&
    appointment.employeeId !== req.user.employeeId
  ) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only view their own assigned appointments',
    });
    return;
  }

  const history = await listAppointmentHistory(appointment.id);

  sendResponse(res, {
    statusCode: 200,
    message: 'Appointment fetched successfully',
    data: {
      ...appointment,
      history,
    },
  });
};

export const getAdminAppointmentHistory: RequestHandler = async (req, res) => {
  if (!requireAdminRole(req, res)) {
    return;
  }

  const parsedQuery = appointmentHistoryQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid history query parameters',
      errors: formatZodIssues(parsedQuery.error.issues),
    });
    return;
  }

  const records = await listAdminAppointmentHistory(parsedQuery.data);

  sendResponse(res, {
    statusCode: 200,
    message: 'Appointment history fetched successfully',
    data: records,
  });
};

export const getSingleAppointmentHistory: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const appointment = await getAppointmentById(parsedParams.data.id);

  if (!appointment) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Appointment not found',
    });
    return;
  }

  if (
    req.user?.role === 'employee' &&
    appointment.employeeId !== req.user.employeeId
  ) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: employees can only view history for their own assigned appointments',
    });
    return;
  }

  const history = await listAppointmentHistory(appointment.id);

  sendResponse(res, {
    statusCode: 200,
    message: 'Appointment history fetched successfully',
    data: history,
  });
};

export const rescheduleAppointmentById: RequestHandler = async (req, res) => {
  if (!requireAdminRole(req, res)) {
    return;
  }

  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const parsedBody = rescheduleAppointmentSchema.safeParse(req.body);

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const customerPhone =
    typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : undefined;

  const result = await rescheduleAppointment(
    parsedParams.data.id,
    parsedBody.data,
    customerPhone,
    buildRestActor(req),
  );

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, {
        statusCode: 404,
        message: 'Appointment not found',
      });
      return;
    case 'forbidden':
      sendResponse(res, {
        statusCode: 403,
        message: 'Phone number does not match this appointment',
      });
      return;
    case 'invalid_status':
      sendResponse(res, {
        statusCode: 409,
        message: `Appointment cannot be rescheduled while status is '${result.appointment.status}'`,
        data: result.appointment,
      });
      return;
    case 'no_availability':
      sendResponse(res, {
        statusCode: 409,
        message: 'No employee is available for the requested new time slot',
        data: {
          appointment: result.appointment,
          suggestedSlots: result.suggestedSlots,
        },
      });
      return;
    case 'unchanged':
      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment is already scheduled for that time slot',
        data: {
          appointment: result.appointment,
          unchanged: true,
          reassigned: false,
        },
      });
      return;
    case 'rescheduled':
      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment rescheduled successfully',
        data: {
          appointment: result.appointment,
          assignment: result.assignment,
          notifications: result.notifications,
          unchanged: false,
          reassigned: result.reassigned,
        },
      });
      return;
  }
};

export const cancelAppointmentById: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const customerPhone =
    typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : undefined;

  const result = await cancelAppointment(
    parsedParams.data.id,
    customerPhone,
    buildRestActor(req),
  );

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, {
        statusCode: 404,
        message: 'Appointment not found',
      });
      return;
    case 'forbidden':
      sendResponse(res, {
        statusCode: 403,
        message: 'Phone number does not match this appointment',
      });
      return;
    case 'already_cancelled':
      sendResponse(res, {
        statusCode: 409,
        message: 'Appointment is already cancelled',
        data: result.appointment,
      });
      return;
    case 'cannot_cancel_in_progress':
      sendResponse(res, {
        statusCode: 409,
        message: 'Appointment is already in progress and cannot be cancelled',
        data: result.appointment,
      });
      return;
    case 'cannot_cancel_completed':
      sendResponse(res, {
        statusCode: 409,
        message: 'Completed appointments cannot be cancelled',
        data: result.appointment,
      });
      return;
    case 'cancelled':
      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment cancelled successfully',
        data: {
          appointment: result.appointment,
          notifications: result.notifications,
        },
      });
      return;
  }
};

export const getAppointmentTracker: RequestHandler = async (req, res) => {
  const parsedParams = trackingTokenParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid tracking token',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const tracker = await getAppointmentTrackerByToken(parsedParams.data.trackingToken);

  if (!tracker) {
    sendResponse(res, {
      statusCode: 404,
      message: 'Appointment tracker not found',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message: 'Appointment tracker fetched successfully',
    data: tracker,
  });
};

export const markAppointmentArrived: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const parsedBody = arriveAppointmentSchema.safeParse(req.body ?? {});

  if (!parsedBody.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsedBody.error.issues),
    });
    return;
  }

  const scopedEmployeeId =
    req.user?.role === 'employee' ? (req.user.employeeId ?? -1) : undefined;

  const result = await arriveAppointment(
    parsedParams.data.id,
    scopedEmployeeId,
    parsedBody.data.startWork,
    buildRestActor(req),
  );

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, { statusCode: 404, message: 'Appointment not found' });
      return;
    case 'forbidden':
      sendResponse(res, {
        statusCode: 403,
        message: 'Forbidden: employees can only update their own assigned appointments',
      });
      return;
    case 'invalid_status':
      sendResponse(res, {
        statusCode: 409,
        message: `Appointment cannot be marked arrived while status is '${result.appointment.status}'`,
        data: result.appointment,
      });
      return;
    case 'updated':
      sendResponse(res, {
        statusCode: 200,
        message:
          result.appointment.status === 'in_progress'
            ? 'Technician marked arrived and appointment moved to in progress'
            : 'Technician marked as arrived',
        data: {
          appointment: result.appointment,
          notifications: result.notifications,
        },
      });
      return;
  }
};

export const markAppointmentStarted: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const scopedEmployeeId =
    req.user?.role === 'employee' ? (req.user.employeeId ?? -1) : undefined;

  const result = await startAppointment(
    parsedParams.data.id,
    scopedEmployeeId,
    buildRestActor(req),
  );

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, { statusCode: 404, message: 'Appointment not found' });
      return;
    case 'forbidden':
      sendResponse(res, {
        statusCode: 403,
        message: 'Forbidden: employees can only start their own assigned appointments',
      });
      return;
    case 'invalid_status':
      sendResponse(res, {
        statusCode: 409,
        message: `Appointment cannot be started while status is '${result.appointment.status}'`,
        data: result.appointment,
      });
      return;
    case 'updated':
      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment marked as in progress',
        data: {
          appointment: result.appointment,
          notifications: result.notifications,
        },
      });
      return;
  }
};

export const markAppointmentCompleted: RequestHandler = async (req, res) => {
  const parsedParams = idParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid appointment ID',
      errors: formatZodIssues(parsedParams.error.issues),
    });
    return;
  }

  const scopedEmployeeId =
    req.user?.role === 'employee' ? (req.user.employeeId ?? -1) : undefined;

  const result = await completeAppointment(
    parsedParams.data.id,
    scopedEmployeeId,
    buildRestActor(req),
  );

  switch (result.outcome) {
    case 'not_found':
      sendResponse(res, { statusCode: 404, message: 'Appointment not found' });
      return;
    case 'forbidden':
      sendResponse(res, {
        statusCode: 403,
        message: 'Forbidden: employees can only complete their own assigned appointments',
      });
      return;
    case 'invalid_status':
      sendResponse(res, {
        statusCode: 409,
        message: `Appointment cannot be completed while status is '${result.appointment.status}'`,
        data: result.appointment,
      });
      return;
    case 'updated':
      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment marked as completed',
        data: {
          appointment: result.appointment,
          notifications: result.notifications,
        },
      });
      return;
  }
};
