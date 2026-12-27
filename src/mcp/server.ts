import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SERVICE_TYPE_CATALOG, SERVICE_TYPES } from '../db/schema/constants.js';
import {
  availabilityQuerySchema,
  createAppointmentSchema,
  listByPhoneQuerySchema,
  ownedAppointmentLookupSchema,
  rescheduleAppointmentSchema,
} from '../modules/appointments/appointment.schema.js';
import {
  cancelAppointment,
  checkAvailability,
  createAppointment,
  listAppointmentsByPhone,
  rescheduleAppointment,
  resolveOwnedAppointment,
  type AppointmentWithEmployee,
} from '../modules/appointments/appointment.service.js';
import {
  createCustomerSchema,
  findCustomerSchema,
} from '../modules/customers/customer.schema.js';
import {
  createCustomer,
  findCustomerById,
  findCustomerByPhone,
  findCustomers,
} from '../modules/customers/customer.service.js';
import { env } from '../config/env.js';
import { formatTimeWindow, getCurrentDateTimeSnapshot } from '../utils/date.js';
import { logger } from '../utils/logger.js';
import { formatZodIssues, normalizePhone } from '../utils/validation.js';
import { handleToolError, toToolError, toToolSuccess } from './helpers.js';

const serviceTypeEnumSchema = z.enum(SERVICE_TYPES);

const summarizeAppointmentChoices = (items: AppointmentWithEmployee[]) =>
  items.map((item) => ({
    bookingCode: item.bookingCode,
    trackingUrl: item.trackingUrl,
    appointmentId: item.id,
    serviceType: item.serviceType,
    status: item.status,
    arrivalWindow: formatTimeWindow(item.slotStart, item.slotEnd),
    address: item.address,
    problem: item.problem,
    technicianName: item.employee.name,
  }));

const VOICE_AGENT_MCP_INSTRUCTIONS = [
  'You are the phone booking backend for Mr. Booker Home Services.',
  `Always interpret dates and times in ${env.APP_TIMEZONE} (+05:30). Call get_current_datetime before converting relative dates like "today" or "tomorrow".`,
  'At call start, call get_caller_context first so registered callers are recognized automatically without asking for their phone number.',
  'If recognized is false (first-time caller or calling from a different phone): for new bookings ask if they want to use the calling line; for existing bookings look up via bookingCode (+ customerName) or registered customerPhone/name.',
  'Always call check_availability before book_appointment. If available is false, read suggestedSlots aloud and wait for verbal confirmation before calling book_appointment.',
  'For reschedule or cancel, confirm bookingCode if multiple active appointments exist.',
].join(' ');

export interface McpRequestContext {
  callerPhone?: string;
}

export const createMcpServer = (context: McpRequestContext = {}): McpServer => {
  const callerPhone = context.callerPhone ? normalizePhone(context.callerPhone) : undefined;
  const mcpActor = {
    actorType: 'mcp' as const,
    callerPhone: callerPhone ?? null,
  };

  const server = new McpServer(
    {
      name: 'mrbooker',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
      instructions: VOICE_AGENT_MCP_INSTRUCTIONS,
    },
  );

  server.registerTool(
    'get_caller_context',
    {
      title: 'Get Caller Context',
      description:
        'Check the incoming SIP calling phone number (x-caller-phone) against registered customers and active appointments. Always call this first on a phone call so already-registered callers are greeted directly without asking for their phone number.',
      annotations: {
        title: 'Get Caller Context',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      if (!callerPhone) {
        return toToolSuccess(
          'No SIP calling number header is present on this session. Ask for the caller phone number, name, or bookingCode.',
          {
            callerPhoneDetected: false,
            recognized: false,
            callerPhone: null,
            customer: null,
            activeAppointments: [],
          },
        );
      }

      const [customer, activeAppointments] = await Promise.all([
        findCustomerByPhone(callerPhone),
        listAppointmentsByPhone(callerPhone, true),
      ]);
      const recognized = customer !== null || activeAppointments.length > 0;

      logger.debug(
        {
          event: 'mcp.tool',
          toolName: 'get_caller_context',
          recognized,
          activeCount: activeAppointments.length,
        },
        'Executed get_caller_context',
      );

      return toToolSuccess(
        recognized
          ? `Recognized caller ${customer?.name ?? activeAppointments[0]?.customerName} (${callerPhone}) with ${activeAppointments.length} active appointment(s).`
          : `Caller phone ${callerPhone} is not registered yet (could be a new customer or calling from a different phone).`,
        {
          callerPhoneDetected: true,
          callerPhone,
          recognized,
          customer,
          activeAppointments: summarizeAppointmentChoices(activeAppointments),
        },
      );
    },
  );

  server.registerTool(
    'get_current_datetime',
    {
      title: 'Get Current Date and Time',
      description:
        'Return the current date, local time, weekday, timezone (Asia/Kolkata), and configured business hours so relative caller requests like "today" or "tomorrow at 10 AM" convert cleanly to ISO-8601 timestamps.',
      annotations: {
        title: 'Get Current Date and Time',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const snapshot = getCurrentDateTimeSnapshot();
      logger.debug(
        { event: 'mcp.tool', toolName: 'get_current_datetime', localDate: snapshot.localDate },
        'Executed get_current_datetime',
      );

      return toToolSuccess(`Current local time is ${snapshot.weekday}, ${snapshot.localDateTime} (${snapshot.timeZone}).`, {
        ...snapshot,
        businessHours: {
          startHour: env.BUSINESS_HOUR_START,
          endHour: env.BUSINESS_HOUR_END,
          defaultSlotWindowMinutes: env.DEFAULT_SLOT_WINDOW_MINUTES,
          utcOffset: '+05:30',
        },
      });
    },
  );

  server.registerTool(
    'find_customer',
    {
      title: 'Find Customer',
      description:
        'Look up existing customer records by id, phone number, email, or name. Provide at least one field. Returns matching customers so you can reuse customerId when booking.',
      inputSchema: {
        id: z.number().int().positive().optional().describe('Customer ID'),
        phone: z
          .string()
          .optional()
          .describe('Customer phone number (formatting spaces/dashes are ignored)'),
        email: z.string().optional().describe('Customer email address'),
        name: z.string().optional().describe('Partial or full customer name'),
      },
      annotations: {
        title: 'Find Customer',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const defaultPhone =
          !args.id && !args.phone && !args.email && !args.name ? callerPhone : undefined;
        const parsed = findCustomerSchema.safeParse({
          ...args,
          phone: args.phone ?? defaultPhone,
        });
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid search criteria',
            formatZodIssues(parsed.error.issues),
          );
        }

        const matches = await findCustomers(parsed.data);
        logger.debug(
          { event: 'mcp.tool', toolName: 'find_customer', matchCount: matches.length },
          'Executed find_customer',
        );

        return toToolSuccess(
          matches.length > 0
            ? `Found ${matches.length} matching customer(s).`
            : 'No matching customers found.',
          { customers: matches },
        );
      } catch (error) {
        return handleToolError('find_customer', error);
      }
    },
  );

  server.registerTool(
    'create_customer',
    {
      title: 'Create Customer',
      description:
        'Create a new customer record using name, phone number, and optional email and address. Idempotent by normalized phone number: if a customer with that phone already exists, returns the existing record.',
      inputSchema: {
        name: z.string().describe('Full name of the customer'),
        phone: z
          .string()
          .optional()
          .describe('Customer phone number (defaults to detected SIP caller phone when omitted)'),
        email: z
          .string()
          .optional()
          .describe('Optional customer email address for email confirmations'),
        address: z.string().optional().describe('Optional default home service address'),
      },
      annotations: {
        title: 'Create Customer',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const parsed = createCustomerSchema.safeParse({
          ...args,
          phone: args.phone ?? callerPhone,
        });
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid customer details',
            formatZodIssues(parsed.error.issues),
          );
        }

        const result = await createCustomer(parsed.data);
        logger.info(
          {
            event: 'mcp.tool',
            toolName: 'create_customer',
            outcome: result.outcome,
            customerId: result.customer.id,
          },
          'Executed create_customer',
        );

        return toToolSuccess(
          result.outcome === 'created'
            ? 'Customer created successfully.'
            : 'Customer with this phone number already exists.',
          {
            created: result.outcome === 'created',
            customer: result.customer,
          },
        );
      } catch (error) {
        return handleToolError('create_customer', error);
      }
    },
  );

  server.registerTool(
    'get_service_types',
    {
      title: 'Get Service Types',
      description:
        'List all supported home service categories (code, label, and description) so you can classify the customer problem before checking availability or booking.',
      annotations: {
        title: 'Get Service Types',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      logger.debug({ event: 'mcp.tool', toolName: 'get_service_types' }, 'Executed get_service_types');
      return toToolSuccess('Supported home service types fetched.', {
        serviceTypes: SERVICE_TYPE_CATALOG,
      });
    },
  );

  server.registerTool(
    'check_availability',
    {
      title: 'Check Availability',
      description:
        'Check whether any active technician for a given service type is available during the requested arrival window (ISO-8601 with timezone offset). If slotEnd is omitted, a default 2-hour arrival window is used. Includes a travel/overrun buffer and treats technicians currently in_progress as busy. When unavailable, returns suggestedSlots (next open arrival windows within business hours) so you can offer alternatives and confirm with the caller before booking.',
      inputSchema: {
        serviceType: serviceTypeEnumSchema.describe('Service category code from get_service_types'),
        slotStart: z
          .string()
          .describe('Start of requested arrival window (ISO-8601 with timezone offset, e.g. 2026-12-21T10:00:00+05:30)'),
        slotEnd: z
          .string()
          .optional()
          .describe('Optional end of arrival window (defaults to DEFAULT_SLOT_WINDOW_MINUTES after slotStart)'),
        address: z
          .string()
          .optional()
          .describe('Optional customer service address to rank available technicians nearest-first'),
        latitude: z
          .number()
          .min(-90)
          .max(90)
          .optional()
          .describe('Optional customer latitude (provide together with longitude)'),
        longitude: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe('Optional customer longitude (provide together with latitude)'),
      },
      annotations: {
        title: 'Check Availability',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const parsed = availabilityQuerySchema.safeParse(args);
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid availability request',
            formatZodIssues(parsed.error.issues),
          );
        }

        const availability = await checkAvailability(parsed.data);
        logger.debug(
          {
            event: 'mcp.tool',
            toolName: 'check_availability',
            serviceType: availability.serviceType,
            availableCount: availability.availableCount,
            suggestedCount: availability.suggestedSlots.length,
          },
          'Executed check_availability',
        );

        const suggestionSummary =
          availability.suggestedSlots.length > 0
            ? ` Next open window(s): ${availability.suggestedSlots
                .map((slot) => slot.arrivalWindow)
                .join('; ')}. Ask the caller to confirm one before booking.`
            : '';

        return toToolSuccess(
          availability.available
            ? `${availability.availableCount} technician(s) available for ${availability.serviceType}.`
            : `No technicians are available for ${availability.serviceType} in that arrival window.${suggestionSummary}`,
          availability,
        );
      } catch (error) {
        return handleToolError('check_availability', error);
      }
    },
  );

  server.registerTool(
    'book_appointment',
    {
      title: 'Book Appointment',
      description:
        'Book a home service appointment with a flexible arrival window (slotEnd optional; defaults to 2 hours). Automatically assigns the nearest available technician using live GPS, last attended appointment, or base location, prevents double-booking and overruns, supports idempotencyKey, returns a voice-friendly bookingCode (e.g. MB-4821), and notifies both customer and technician.',
      inputSchema: {
        serviceType: serviceTypeEnumSchema.describe('Service category code from get_service_types'),
        customerId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional existing customer ID to link and autofill missing contact details'),
        customerName: z
          .string()
          .optional()
          .describe('Customer name (required if customerId is not provided)'),
        customerPhone: z
          .string()
          .optional()
          .describe('Customer registered phone number (required if customerId is not provided)'),
        customerEmail: z
          .string()
          .optional()
          .describe('Optional customer email for confirmation email'),
        address: z
          .string()
          .optional()
          .describe('Service address (required if customerId has no saved address)'),
        latitude: z
          .number()
          .min(-90)
          .max(90)
          .optional()
          .describe('Optional service latitude (provide together with longitude)'),
        longitude: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe('Optional service longitude (provide together with latitude)'),
        problem: z.string().describe('Brief description of the problem the customer is facing'),
        slotStart: z
          .string()
          .describe('Start of arrival window (future ISO-8601 datetime with timezone offset)'),
        slotEnd: z
          .string()
          .optional()
          .describe('Optional end of arrival window (defaults to 2 hours after slotStart)'),
        idempotencyKey: z
          .string()
          .optional()
          .describe('Optional unique key to safely retry without creating duplicate bookings'),
      },
      annotations: {
        title: 'Book Appointment',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        let resolvedInput = {
          serviceType: args.serviceType,
          customerId: args.customerId,
          customerName: args.customerName,
          customerPhone: args.customerPhone ?? callerPhone,
          customerEmail: args.customerEmail,
          address: args.address,
          latitude: args.latitude,
          longitude: args.longitude,
          problem: args.problem,
          slotStart: args.slotStart,
          slotEnd: args.slotEnd,
          idempotencyKey: args.idempotencyKey,
        };

        if (args.customerId !== undefined) {
          const customer = await findCustomerById(args.customerId);
          if (!customer) {
            return toToolError('NOT_FOUND', `Customer #${args.customerId} was not found.`);
          }

          resolvedInput = {
            ...resolvedInput,
            customerName: resolvedInput.customerName ?? customer.name,
            customerPhone: args.customerPhone ?? customer.phone,
            customerEmail: resolvedInput.customerEmail ?? customer.email ?? undefined,
            address: resolvedInput.address ?? customer.address ?? undefined,
          };
        }

        const parsed = createAppointmentSchema.safeParse(resolvedInput);
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid booking details',
            formatZodIssues(parsed.error.issues),
          );
        }

        const result = await createAppointment(parsed.data, mcpActor);

        switch (result.outcome) {
          case 'customer_not_found':
            return toToolError('NOT_FOUND', 'Customer was not found.');
          case 'no_availability': {
            const suggestionNote =
              result.suggestedSlots.length > 0
                ? ` Suggested next window(s): ${result.suggestedSlots
                    .map((slot) => slot.arrivalWindow)
                    .join('; ')}. Confirm one with the caller before booking.`
                : '';
            return toToolError(
              'NO_AVAILABILITY',
              `No technician is available for the requested service type and arrival window.${suggestionNote}`,
              { suggestedSlots: result.suggestedSlots },
            );
          }
          case 'idempotent_replay': {
            const windowLabel = formatTimeWindow(
              result.appointment.slotStart,
              result.appointment.slotEnd,
            );
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} was already booked for this idempotency key with ${result.appointment.employee.name} (arrival window: ${windowLabel}).`,
              {
                replayed: true,
                bookingCode: result.appointment.bookingCode,
                trackingUrl: result.appointment.trackingUrl,
                appointment: result.appointment,
                notifications: result.notifications,
              },
            );
          }
          case 'booked': {
            const windowLabel = formatTimeWindow(
              result.appointment.slotStart,
              result.appointment.slotEnd,
            );
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} booked with ${result.appointment.employee.name} (${result.appointment.employee.phone}). Arrival window: ${windowLabel}. Share booking code ${result.appointment.bookingCode} with the customer; live tracking updates were sent to their phone/WhatsApp.`,
              {
                replayed: false,
                bookingCode: result.appointment.bookingCode,
                trackingUrl: result.appointment.trackingUrl,
                appointment: result.appointment,
                assignment: result.assignment,
                notifications: result.notifications,
              },
            );
          }
        }
      } catch (error) {
        return handleToolError('book_appointment', error);
      }
    },
  );

  server.registerTool(
    'list_customer_appointments',
    {
      title: 'List Customer Appointments',
      description:
        'Look up all appointments belonging to a customer mobile number. Always call this first when a caller wants to check, reschedule, or cancel an appointment so you can verify ownership and handle multiple active bookings on the same number.',
      inputSchema: {
        customerPhone: z
          .string()
          .optional()
          .describe('Customer registered mobile number (defaults to detected SIP caller phone when omitted)'),
        activeOnly: z
          .boolean()
          .optional()
          .describe('If true (default), returns only pending, confirmed, arrived, and in_progress appointments'),
      },
      annotations: {
        title: 'List Customer Appointments',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const parsed = listByPhoneQuerySchema.safeParse({
          ...args,
          customerPhone: args.customerPhone ?? callerPhone,
        });
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid phone number query',
            formatZodIssues(parsed.error.issues),
          );
        }

        const matches = await listAppointmentsByPhone(
          parsed.data.customerPhone,
          parsed.data.activeOnly,
        );

        return toToolSuccess(
          matches.length > 0
            ? `Found ${matches.length} appointment(s) for this phone number.`
            : 'No appointments found for this phone number.',
          {
            count: matches.length,
            appointments: summarizeAppointmentChoices(matches),
          },
        );
      } catch (error) {
        return handleToolError('list_customer_appointments', error);
      }
    },
  );

  server.registerTool(
    'get_appointment',
    {
      title: 'Get Appointment',
      description:
        'Fetch full details of a customer appointment using customerPhone (defaults to SIP caller phone if no bookingCode is given) or bookingCode (+ optional customerName if calling from a different mobile number).',
      inputSchema: {
        customerPhone: z
          .string()
          .optional()
          .describe('Customer registered mobile number (optional when bookingCode is provided or SIP caller is recognized)'),
        bookingCode: z
          .string()
          .optional()
          .describe('Short booking code sent to the customer (e.g. MB-4821) — ideal when calling from a different number'),
        customerName: z
          .string()
          .optional()
          .describe('Optional customer name to verify ownership when looking up via bookingCode from a different phone'),
        appointmentId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional internal appointment ID'),
      },
      annotations: {
        title: 'Get Appointment',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const hasIdentifier = Boolean(args.bookingCode || args.appointmentId);
        const parsed = ownedAppointmentLookupSchema.safeParse({
          customerPhone: args.customerPhone ?? (hasIdentifier ? undefined : callerPhone),
          bookingCode: args.bookingCode,
          customerName: args.customerName,
          appointmentId: args.appointmentId,
        });
        if (!parsed.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid appointment lookup',
            formatZodIssues(parsed.error.issues),
          );
        }

        const lookup = await resolveOwnedAppointment(parsed.data);

        switch (lookup.outcome) {
          case 'not_found':
            return toToolError('NOT_FOUND', 'No matching appointment was found for that phone number.');
          case 'forbidden':
            return toToolError('FORBIDDEN', 'This appointment does not belong to the provided phone number.');
          case 'multiple_matches':
            return toToolError(
              'MULTIPLE_MATCHES',
              `Found ${lookup.appointments.length} active appointments on this number. Ask the caller which bookingCode or service they mean.`,
              { appointments: summarizeAppointmentChoices(lookup.appointments) },
            );
          case 'found':
            return toToolSuccess(
              `Appointment ${lookup.appointment.bookingCode} fetched.`,
              { appointment: lookup.appointment },
            );
        }
      } catch (error) {
        return handleToolError('get_appointment', error);
      }
    },
  );

  server.registerTool(
    'reschedule_appointment',
    {
      title: 'Reschedule Appointment',
      description:
        'Reschedule an active pending/confirmed appointment to a new future arrival window (slotEnd optional; defaults to 2 hours). Accepts customerPhone (defaults to SIP caller phone when bookingCode is omitted) OR bookingCode (+ optional customerName when calling from a different mobile). Automatically records both the old and new schedule in appointment history.',
      inputSchema: {
        customerPhone: z
          .string()
          .optional()
          .describe('Registered mobile number (optional when bookingCode is provided or SIP caller is recognized)'),
        bookingCode: z
          .string()
          .optional()
          .describe('Short booking code (e.g. MB-4821) — works even when calling from a different mobile number'),
        customerName: z
          .string()
          .optional()
          .describe('Optional customer name to confirm identity with bookingCode'),
        appointmentId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional internal appointment ID'),
        slotStart: z
          .string()
          .describe('New arrival window start (future ISO-8601 datetime with timezone offset)'),
        slotEnd: z
          .string()
          .optional()
          .describe('Optional new arrival window end (defaults to 2 hours after slotStart)'),
      },
      annotations: {
        title: 'Reschedule Appointment',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const hasIdentifier = Boolean(args.bookingCode || args.appointmentId);
        const parsedLookup = ownedAppointmentLookupSchema.safeParse({
          customerPhone: args.customerPhone ?? (hasIdentifier ? undefined : callerPhone),
          bookingCode: args.bookingCode,
          customerName: args.customerName,
          appointmentId: args.appointmentId,
        });
        if (!parsedLookup.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid appointment lookup',
            formatZodIssues(parsedLookup.error.issues),
          );
        }

        const parsedSlot = rescheduleAppointmentSchema.safeParse({
          slotStart: args.slotStart,
          slotEnd: args.slotEnd,
        });
        if (!parsedSlot.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid reschedule arrival window',
            formatZodIssues(parsedSlot.error.issues),
          );
        }

        const lookup = await resolveOwnedAppointment(parsedLookup.data);
        if (lookup.outcome === 'not_found') {
          return toToolError('NOT_FOUND', 'No matching active appointment found for this phone number.');
        }
        if (lookup.outcome === 'forbidden') {
          return toToolError('FORBIDDEN', 'This appointment does not belong to the provided phone number.');
        }
        if (lookup.outcome === 'multiple_matches') {
          return toToolError(
            'MULTIPLE_MATCHES',
            `Found ${lookup.appointments.length} active appointments on this number. Ask the caller which bookingCode or service they want to reschedule.`,
            { appointments: summarizeAppointmentChoices(lookup.appointments) },
          );
        }

        const result = await rescheduleAppointment(
          lookup.appointment.id,
          parsedSlot.data,
          parsedLookup.data.customerPhone,
          mcpActor,
        );

        switch (result.outcome) {
          case 'not_found':
            return toToolError('NOT_FOUND', 'Appointment was not found.');
          case 'forbidden':
            return toToolError('FORBIDDEN', 'This appointment does not belong to the provided phone number.');
          case 'invalid_status':
            return toToolError(
              'INVALID_STATUS',
              `Appointment ${result.appointment.bookingCode} cannot be rescheduled because its status is '${result.appointment.status}'. If the technician is already on site, please connect the caller with support.`,
              { appointment: result.appointment },
            );
          case 'no_availability': {
            const suggestionNote =
              result.suggestedSlots.length > 0
                ? ` Suggested next window(s): ${result.suggestedSlots
                    .map((slot) => slot.arrivalWindow)
                    .join('; ')}. Confirm one with the caller before rescheduling.`
                : '';
            return toToolError(
              'NO_AVAILABILITY',
              `No technician is available for the requested new arrival window. The original appointment remains unchanged.${suggestionNote}`,
              {
                appointment: result.appointment,
                suggestedSlots: result.suggestedSlots,
              },
            );
          }
          case 'unchanged':
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} is already scheduled for that arrival window.`,
              {
                unchanged: true,
                reassigned: false,
                bookingCode: result.appointment.bookingCode,
                appointment: result.appointment,
              },
            );
          case 'rescheduled': {
            const windowLabel = formatTimeWindow(
              result.appointment.slotStart,
              result.appointment.slotEnd,
            );
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} rescheduled to arrival window ${windowLabel} with ${result.appointment.employee.name} (${result.appointment.employee.phone}).`,
              {
                unchanged: false,
                reassigned: result.reassigned,
                bookingCode: result.appointment.bookingCode,
                appointment: result.appointment,
                assignment: result.assignment,
                notifications: result.notifications,
              },
            );
          }
        }
      } catch (error) {
        return handleToolError('reschedule_appointment', error);
      }
    },
  );

  server.registerTool(
    'cancel_appointment',
    {
      title: 'Cancel Appointment',
      description:
        'Cancel a pending/confirmed appointment using customerPhone (defaults to SIP caller phone when bookingCode is omitted) OR bookingCode (+ optional customerName when calling from a different mobile). Releases the technician slot, records the cancellation in history, and notifies both customer and technician.',
      inputSchema: {
        customerPhone: z
          .string()
          .optional()
          .describe('Registered mobile number (optional when bookingCode is provided or SIP caller is recognized)'),
        bookingCode: z
          .string()
          .optional()
          .describe('Short booking code (e.g. MB-4821) — works even when calling from a different mobile number'),
        customerName: z
          .string()
          .optional()
          .describe('Optional customer name to confirm identity with bookingCode'),
        appointmentId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional internal appointment ID'),
      },
      annotations: {
        title: 'Cancel Appointment',
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const hasIdentifier = Boolean(args.bookingCode || args.appointmentId);
        const parsedLookup = ownedAppointmentLookupSchema.safeParse({
          customerPhone: args.customerPhone ?? (hasIdentifier ? undefined : callerPhone),
          bookingCode: args.bookingCode,
          customerName: args.customerName,
          appointmentId: args.appointmentId,
        });
        if (!parsedLookup.success) {
          return toToolError(
            'VALIDATION_ERROR',
            'Invalid appointment lookup',
            formatZodIssues(parsedLookup.error.issues),
          );
        }

        const lookup = await resolveOwnedAppointment(parsedLookup.data);
        if (lookup.outcome === 'not_found') {
          return toToolError('NOT_FOUND', 'No matching appointment found for this phone number.');
        }
        if (lookup.outcome === 'forbidden') {
          return toToolError('FORBIDDEN', 'This appointment does not belong to the provided phone number.');
        }
        if (lookup.outcome === 'multiple_matches') {
          return toToolError(
            'MULTIPLE_MATCHES',
            `Found ${lookup.appointments.length} active appointments on this number. Ask the caller which bookingCode or service they want to cancel.`,
            { appointments: summarizeAppointmentChoices(lookup.appointments) },
          );
        }

        const result = await cancelAppointment(
          lookup.appointment.id,
          parsedLookup.data.customerPhone,
          mcpActor,
        );

        switch (result.outcome) {
          case 'not_found':
            return toToolError('NOT_FOUND', 'Appointment was not found.');
          case 'forbidden':
            return toToolError('FORBIDDEN', 'This appointment does not belong to the provided phone number.');
          case 'cannot_cancel_in_progress':
            return toToolError(
              'INVALID_STATUS',
              `Appointment ${result.appointment.bookingCode} already has a technician on site (${result.appointment.status}) and cannot be cancelled via self-service. Please connect the caller with support.`,
              { appointment: result.appointment },
            );
          case 'cannot_cancel_completed':
            return toToolError(
              'INVALID_STATUS',
              `Appointment ${result.appointment.bookingCode} is already completed and cannot be cancelled.`,
              { appointment: result.appointment },
            );
          case 'already_cancelled':
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} was already cancelled.`,
              {
                alreadyCancelled: true,
                bookingCode: result.appointment.bookingCode,
                appointment: result.appointment,
              },
            );
          case 'cancelled':
            return toToolSuccess(
              `Appointment ${result.appointment.bookingCode} cancelled and technician slot released.`,
              {
                alreadyCancelled: false,
                bookingCode: result.appointment.bookingCode,
                appointment: result.appointment,
                notifications: result.notifications,
              },
            );
        }
      } catch (error) {
        return handleToolError('cancel_appointment', error);
      }
    },
  );

  return server;
};
