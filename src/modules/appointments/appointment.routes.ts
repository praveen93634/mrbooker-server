import { Router } from 'express';
import { authenticate } from '../../http/middleware/authenticate.js';
import { authorize } from '../../http/middleware/authorize.js';
import {
  bookAppointment,
  cancelAppointmentById,
  getAdminAppointmentHistory,
  getAppointment,
  getAppointmentTracker,
  getAppointments,
  getAppointmentsByPhone,
  getAvailability,
  getMyAssignedAppointments,
  getSingleAppointmentHistory,
  markAppointmentArrived,
  markAppointmentCompleted,
  markAppointmentStarted,
  rescheduleAppointmentById,
} from './appointment.controller.js';

export const appointmentRouter = Router();

// Public live-tracking link sent to customers via WhatsApp/SMS/Email.
appointmentRouter.get('/track/:trackingToken', getAppointmentTracker);

appointmentRouter.use(authenticate);

appointmentRouter.get('/my', authorize('appointments', 'read'), getMyAssignedAppointments);
appointmentRouter.get('/history', authorize('appointments', 'read'), getAdminAppointmentHistory);
appointmentRouter.get('/availability', authorize('appointments', 'read'), getAvailability);
appointmentRouter.get('/by-phone', authorize('appointments', 'read'), getAppointmentsByPhone);
appointmentRouter.post('/', authorize('appointments', 'create'), bookAppointment);
appointmentRouter.get('/', authorize('appointments', 'read'), getAppointments);
appointmentRouter.get('/:id/history', authorize('appointments', 'read'), getSingleAppointmentHistory);
appointmentRouter.get('/:id', authorize('appointments', 'read'), getAppointment);
appointmentRouter.patch('/:id/reschedule', authorize('appointments', 'edit'), rescheduleAppointmentById);
appointmentRouter.patch('/:id/arrive', authorize('appointments', 'edit'), markAppointmentArrived);
appointmentRouter.patch('/:id/start', authorize('appointments', 'edit'), markAppointmentStarted);
appointmentRouter.patch('/:id/complete', authorize('appointments', 'edit'), markAppointmentCompleted);
appointmentRouter.patch('/:id/cancel', authorize('appointments', 'delete'), cancelAppointmentById);
