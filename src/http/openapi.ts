import {
  APPOINTMENT_EVENT_ACTORS,
  APPOINTMENT_EVENT_TYPES,
  APPOINTMENT_STATUSES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_RECIPIENT_ROLES,
  NOTIFICATION_STATUSES,
  PUSH_PLATFORMS,
  SERVICE_TYPE_CATALOG,
  SERVICE_TYPES,
} from '../db/schema/constants.js';

const errorResponseSchema = {
  type: 'object',
  required: ['success', 'message'],
  properties: {
    success: { type: 'boolean', example: false },
    message: { type: 'string', example: 'Validation failed' },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string', example: 'latitude' },
          message: { type: 'string', example: 'latitude must be between -90 and 90' },
        },
      },
    },
  },
};

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'MrBooker Server API',
    version: '1.0.0',
    description:
      'Backend API for a home-service appointment booking system with dynamic technicians, live employee app location updates, nearest-available dispatch, concurrency-safe double-booking prevention, SMS/email notifications, monitoring, and a stateless Streamable HTTP MCP server for voice agents.',
  },
  servers: [
    {
      url: '/',
      description: 'Current server',
    },
  ],
  tags: [
    {
      name: 'Auth',
      description: 'JWT access token + rotating refresh token authentication for admins and employees',
    },
    { name: 'Monitoring', description: 'Health check and runtime metrics endpoints' },
    {
      name: 'Employees',
      description:
        'Manage technicians dynamically (admin), toggle presence, and ingest live GPS locations from the employee app (RBAC protected)',
    },
    {
      name: 'Appointments',
      description:
        'Check nearest available technicians, book appointments, fetch assigned employee jobs, and manage lifecycle/cancellations (RBAC protected)',
    },
    {
      name: 'MCP',
      description:
        'Stateless Streamable HTTP Model Context Protocol endpoint used by AI voice agents',
    },
  ],
  components: {
    securitySchemes: {
      CookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'mb_sid',
        description:
          'Opaque JWE-encrypted HttpOnly session cookie set automatically alongside mb_rt by POST /api/auth/login and /api/auth/refresh (use fetch credentials: "include"). State-changing requests using cookies require a valid Origin header.',
      },
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Short-lived JWT access token for non-browser clients (mobile app, CLI, scripts), returned by POST /api/auth/token and body-based /api/auth/refresh.',
      },
      McpApiKey: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
        description: 'Optional MCP API key (required only when MCP_API_KEY is configured)',
      },
    },
    parameters: {
      IdPathParam: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Positive integer resource ID',
        schema: { type: 'integer', minimum: 1, example: 1 },
      },
    },
    schemas: {
      ServiceType: {
        type: 'string',
        enum: [...SERVICE_TYPES],
        description: SERVICE_TYPE_CATALOG.map((item) => `${item.code}: ${item.description}`).join(
          ' | ',
        ),
      },
      AppointmentStatus: {
        type: 'string',
        enum: [...APPOINTMENT_STATUSES],
      },
      LocationSource: {
        type: 'string',
        enum: ['employee_live_location', 'last_appointment', 'employee_base', 'unknown'],
      },
      SelectionStrategy: {
        type: 'string',
        enum: ['nearest_distance', 'availability_fallback'],
      },
      ApiErrorResponse: errorResponseSchema,
      AuthLoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'admin@mrbooker.local' },
          password: { type: 'string', example: 'ChangeMe123!' },
        },
      },
      AuthRefreshRequest: {
        type: 'object',
        required: ['refreshToken'],
        properties: {
          refreshToken: { type: 'string', example: 'opaque-base64url-refresh-token' },
        },
      },
      AuthLogoutRequest: {
        type: 'object',
        properties: {
          refreshToken: { type: 'string', example: 'opaque-base64url-refresh-token' },
          allDevices: { type: 'boolean', default: false },
        },
      },
      AuthUser: {
        type: 'object',
        properties: {
          userId: { type: 'integer', example: 1 },
          email: { type: 'string', format: 'email', example: 'admin@mrbooker.local' },
          name: { type: 'string', example: 'System Admin' },
          role: { type: 'string', enum: ['admin', 'employee'] },
          permissions: {
            type: 'array',
            items: { type: 'string', example: 'employees:create' },
          },
          employeeId: { type: 'integer', nullable: true, example: null },
        },
      },
      Employee: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          name: { type: 'string', example: 'Karthik' },
          phone: { type: 'string', example: '+919876543210' },
          email: { type: 'string', format: 'email', nullable: true, example: 'karthik@mrbooker.local' },
          serviceType: { $ref: '#/components/schemas/ServiceType' },
          isActive: { type: 'boolean', example: true },
          lastAddress: { type: 'string', nullable: true, example: 'Perambur, Chennai' },
          lastLatitude: { type: 'number', nullable: true, example: 13.1187 },
          lastLongitude: { type: 'number', nullable: true, example: 80.2337 },
          lastLocationUpdatedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: '2026-12-21T08:30:00.000Z',
          },
          pushToken: {
            type: 'string',
            nullable: true,
            example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]',
          },
          pushPlatform: {
            type: 'string',
            nullable: true,
            enum: [...PUSH_PLATFORMS],
            example: 'expo',
          },
          pushTokenUpdatedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: '2026-12-23T08:30:00.000Z',
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      AssignedEmployeeSummary: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          name: { type: 'string', example: 'Karthik' },
          phone: { type: 'string', example: '+919876543210' },
          serviceType: { $ref: '#/components/schemas/ServiceType' },
        },
      },
      RankedAvailableEmployee: {
        allOf: [
          { $ref: '#/components/schemas/AssignedEmployeeSummary' },
          {
            type: 'object',
            properties: {
              distanceKm: { type: 'number', nullable: true, example: 2.41 },
              lastKnownAddress: { type: 'string', nullable: true, example: 'Perambur, Chennai' },
              locationSource: { $ref: '#/components/schemas/LocationSource' },
              activeJobsOnDay: { type: 'integer', example: 1 },
            },
          },
        ],
      },
      AssignmentDetails: {
        type: 'object',
        properties: {
          selectionStrategy: { $ref: '#/components/schemas/SelectionStrategy' },
          distanceKm: { type: 'number', nullable: true, example: 2.41 },
          lastKnownAddress: { type: 'string', nullable: true, example: 'Perambur, Chennai' },
          locationSource: { $ref: '#/components/schemas/LocationSource' },
        },
      },
      SuggestedSlot: {
        type: 'object',
        properties: {
          slotStart: { type: 'string', format: 'date-time' },
          slotEnd: { type: 'string', format: 'date-time' },
          arrivalWindow: { type: 'string', example: '23 Dec 2026, 11:00 am – 1:00 pm' },
          availableCount: { type: 'integer', example: 2 },
          nearestEmployee: {
            type: 'object',
            properties: {
              id: { type: 'integer', example: 1 },
              name: { type: 'string', example: 'Karthik Rajan' },
              distanceKm: { type: 'number', nullable: true, example: 2.41 },
              locationSource: { $ref: '#/components/schemas/LocationSource' },
            },
          },
        },
      },
      AppointmentWithEmployee: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 10 },
          bookingCode: { type: 'string', example: 'MB-4821' },
          trackingToken: {
            type: 'string',
            format: 'uuid',
            example: 'c9b8f392-2b6b-4fd2-9c3c-72db1b49d9d5',
          },
          trackingUrl: {
            type: 'string',
            format: 'uri',
            example: 'http://localhost:4000/api/appointments/track/c9b8f392-2b6b-4fd2-9c3c-72db1b49d9d5',
          },
          customerId: { type: 'integer', nullable: true, example: 3 },
          employeeId: { type: 'integer', example: 1 },
          serviceType: { $ref: '#/components/schemas/ServiceType' },
          customerName: { type: 'string', example: 'Arun Kumar' },
          customerPhone: { type: 'string', example: '+919812345678' },
          customerEmail: { type: 'string', nullable: true, example: 'arun@example.com' },
          address: { type: 'string', example: 'Kolathur, Chennai' },
          latitude: { type: 'number', nullable: true, example: 13.124 },
          longitude: { type: 'number', nullable: true, example: 80.2121 },
          problem: { type: 'string', example: 'Kitchen sink pipe leaking' },
          slotStart: { type: 'string', format: 'date-time' },
          slotEnd: { type: 'string', format: 'date-time' },
          arrivedAt: { type: 'string', format: 'date-time', nullable: true },
          startedAt: { type: 'string', format: 'date-time', nullable: true },
          completedAt: { type: 'string', format: 'date-time', nullable: true },
          status: { $ref: '#/components/schemas/AppointmentStatus' },
          idempotencyKey: { type: 'string', nullable: true, example: 'call-9f2c1a-booking-1' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          employee: { $ref: '#/components/schemas/AssignedEmployeeSummary' },
        },
      },
      AppointmentTracker: {
        type: 'object',
        properties: {
          bookingCode: { type: 'string', example: 'MB-4821' },
          trackingToken: { type: 'string', format: 'uuid' },
          trackingUrl: { type: 'string', format: 'uri' },
          status: { $ref: '#/components/schemas/AppointmentStatus' },
          serviceType: { $ref: '#/components/schemas/ServiceType' },
          problem: { type: 'string', example: 'Kitchen sink pipe leaking' },
          address: { type: 'string', example: 'Kolathur, Chennai' },
          arrivalWindow: { type: 'string', example: '23 Dec 2026, 11:00 am – 1:00 pm' },
          slotStart: { type: 'string', format: 'date-time' },
          slotEnd: { type: 'string', format: 'date-time' },
          milestones: {
            type: 'object',
            properties: {
              bookedAt: { type: 'string', format: 'date-time' },
              arrivedAt: { type: 'string', format: 'date-time', nullable: true },
              startedAt: { type: 'string', format: 'date-time', nullable: true },
              completedAt: { type: 'string', format: 'date-time', nullable: true },
            },
          },
          timeline: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                step: { type: 'string', enum: ['booked', 'arrived', 'in_progress', 'completed'] },
                label: { type: 'string' },
                completed: { type: 'boolean' },
                current: { type: 'boolean' },
                timestamp: { type: 'string', format: 'date-time', nullable: true },
              },
            },
          },
          technician: {
            type: 'object',
            properties: {
              name: { type: 'string', example: 'Karthik Rajan' },
              phone: { type: 'string', example: '+919876543210' },
              liveLocation: {
                type: 'object',
                nullable: true,
                properties: {
                  latitude: { type: 'number', example: 13.1187 },
                  longitude: { type: 'number', example: 80.2337 },
                  updatedAt: { type: 'string', format: 'date-time', nullable: true },
                },
              },
            },
          },
        },
      },
      AppointmentEvent: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 42 },
          appointmentId: { type: 'integer', example: 10 },
          bookingCode: { type: 'string', example: 'MB-4821' },
          eventType: { type: 'string', enum: [...APPOINTMENT_EVENT_TYPES] },
          actorType: { type: 'string', enum: [...APPOINTMENT_EVENT_ACTORS] },
          actorUserId: { type: 'integer', nullable: true },
          actorEmployeeId: { type: 'integer', nullable: true },
          callerPhone: { type: 'string', nullable: true, example: '+919812345678' },
          previousStatus: { type: 'string', nullable: true, enum: [...APPOINTMENT_STATUSES] },
          newStatus: { type: 'string', enum: [...APPOINTMENT_STATUSES] },
          previousSlotStart: { type: 'string', format: 'date-time', nullable: true },
          previousSlotEnd: { type: 'string', format: 'date-time', nullable: true },
          newSlotStart: { type: 'string', format: 'date-time' },
          newSlotEnd: { type: 'string', format: 'date-time' },
          previousEmployeeId: { type: 'integer', nullable: true },
          newEmployeeId: { type: 'integer', nullable: true },
          previousEmployeeName: { type: 'string', nullable: true, example: 'Karthik Rajan' },
          newEmployeeName: { type: 'string', nullable: true, example: 'Suresh Babu' },
          reason: { type: 'string', nullable: true },
          metadata: { type: 'object', nullable: true, additionalProperties: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Notification: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 21 },
          appointmentId: { type: 'integer', example: 10 },
          channel: { type: 'string', enum: [...NOTIFICATION_CHANNELS] },
          recipientRole: { type: 'string', enum: [...NOTIFICATION_RECIPIENT_ROLES] },
          recipient: { type: 'string', example: '+919812345678' },
          subject: { type: 'string', nullable: true, example: 'Schedule Fixed (MB-4821) – Plumbing | Mr. Booker' },
          message: { type: 'string' },
          status: { type: 'string', enum: [...NOTIFICATION_STATUSES] },
          externalMessageId: { type: 'string', nullable: true, example: 'SMxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' },
          errorMessage: { type: 'string', nullable: true },
          sentAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      CreateEmployeeRequest: {
        type: 'object',
        required: ['name', 'phone', 'serviceType'],
        properties: {
          name: { type: 'string', example: 'Karthik' },
          phone: { type: 'string', example: '+919876543210' },
          email: {
            type: 'string',
            format: 'email',
            description: 'Optional employee email (required when setting password)',
            example: 'karthik@mrbooker.local',
          },
          password: {
            type: 'string',
            minLength: 8,
            description: 'Optional login password (min 8 chars) to create a linked employee account',
            example: 'TechPass123!',
          },
          serviceType: { $ref: '#/components/schemas/ServiceType' },
          isActive: { type: 'boolean', default: true },
          lastAddress: { type: 'string', example: 'Perambur, Chennai' },
          lastLatitude: {
            type: 'number',
            minimum: -90,
            maximum: 90,
            description: 'Must be provided together with lastLongitude',
            example: 13.1187,
          },
          lastLongitude: {
            type: 'number',
            minimum: -180,
            maximum: 180,
            description: 'Must be provided together with lastLatitude',
            example: 80.2337,
          },
        },
      },
      UpdateEmployeeStatusRequest: {
        type: 'object',
        required: ['isActive'],
        properties: {
          isActive: { type: 'boolean', example: true },
        },
      },
      UpdateEmployeeLocationRequest: {
        type: 'object',
        required: ['latitude', 'longitude'],
        properties: {
          latitude: {
            type: 'number',
            minimum: -90,
            maximum: 90,
            example: 13.1187,
          },
          longitude: {
            type: 'number',
            minimum: -180,
            maximum: 180,
            example: 80.2337,
          },
          address: {
            type: 'string',
            description: 'Optional human-readable locality/address reported by the employee app',
            example: 'Perambur, Chennai',
          },
        },
      },
      UpdateEmployeePushTokenRequest: {
        type: 'object',
        required: ['pushToken'],
        properties: {
          pushToken: {
            type: 'string',
            nullable: true,
            description: 'Expo/FCM/APNs device push token, or null to unregister on logout',
            example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]',
          },
          pushPlatform: {
            type: 'string',
            enum: [...PUSH_PLATFORMS],
            description: 'Optional push platform; inferred automatically for Expo tokens',
            example: 'expo',
          },
        },
      },
      CreateAppointmentRequest: {
        type: 'object',
        required: [
          'serviceType',
          'customerName',
          'customerPhone',
          'address',
          'problem',
          'slotStart',
        ],
        properties: {
          serviceType: { $ref: '#/components/schemas/ServiceType' },
          customerId: { type: 'integer', minimum: 1, nullable: true },
          customerName: { type: 'string', example: 'Arun Kumar' },
          customerPhone: { type: 'string', example: '+919812345678' },
          customerEmail: { type: 'string', format: 'email', example: 'arun@example.com' },
          address: { type: 'string', example: 'Kolathur, Chennai' },
          latitude: {
            type: 'number',
            minimum: -90,
            maximum: 90,
            description: 'Optional service latitude (provide together with longitude)',
            example: 13.124,
          },
          longitude: {
            type: 'number',
            minimum: -180,
            maximum: 180,
            description: 'Optional service longitude (provide together with latitude)',
            example: 80.2121,
          },
          problem: { type: 'string', example: 'Kitchen sink pipe leaking' },
          slotStart: {
            type: 'string',
            format: 'date-time',
            description: 'Future ISO-8601 timestamp with timezone offset',
            example: '2026-12-25T14:00:00+05:30',
          },
          slotEnd: {
            type: 'string',
            format: 'date-time',
            description: 'ISO-8601 timestamp with timezone offset (must be after slotStart)',
            example: '2026-12-25T15:00:00+05:30',
          },
          idempotencyKey: {
            type: 'string',
            maxLength: 128,
            description: 'Optional unique key for safe retries without duplicate bookings',
            example: 'call-9f2c1a-booking-1',
          },
        },
      },
    },
  },
  paths: {
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Browser login (sets HttpOnly cookies; omits raw tokens from JSON)',
        description:
          'Intended for browser frontends (e.g. http://localhost:3000 with credentials: "include"). Verifies email/password, sets encrypted HttpOnly cookies (mb_sid at path=/ and mb_rt at path=/api/auth), and returns only metadata + user info (no raw tokens in JSON).',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthLoginRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Authenticated successfully; Set-Cookie headers issued for access & refresh tokens',
            headers: {
              'Set-Cookie': {
                description: 'mb_sid (JWE-encrypted, HttpOnly, Path=/) and mb_rt (opaque refresh token, HttpOnly, Path=/api/auth)',
                schema: { type: 'string' },
              },
            },
            content: {
              'application/json': {
                example: {
                  success: true,
                  message: 'Authenticated successfully',
                  data: {
                    tokenType: 'Bearer',
                    expiresIn: '15m',
                    refreshExpiresAt: '2026-12-28T20:00:00.000Z',
                    user: {
                      userId: 1,
                      email: 'admin@mrbooker.local',
                      name: 'System Admin',
                      role: 'admin',
                      permissions: ['employees:read', 'employees:create'],
                      employeeId: null,
                    },
                  },
                },
              },
            },
          },
          '400': { description: 'Validation failed' },
          '401': { description: 'Invalid email or password' },
          '403': { description: 'User account is deactivated' },
        },
      },
    },
    '/api/auth/token': {
      post: {
        tags: ['Auth'],
        summary: 'Non-browser client login (returns Bearer access & refresh tokens in JSON)',
        description:
          'Intended for non-browser clients (employee mobile app, CLI tools, server scripts). Verifies email/password and returns accessToken and refreshToken in the JSON response body instead of setting browser cookies.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthLoginRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Authenticated successfully with JSON Bearer tokens',
            content: {
              'application/json': {
                example: {
                  success: true,
                  message: 'Authenticated successfully',
                  data: {
                    tokenType: 'Bearer',
                    accessToken: 'eyJhbGciOiJIUzI1NiIs...',
                    refreshToken: 'base64url-refresh-token',
                    expiresIn: '15m',
                    refreshExpiresAt: '2026-12-28T20:00:00.000Z',
                    user: {
                      userId: 2,
                      email: 'karthik@mrbooker.local',
                      name: 'Karthik',
                      role: 'employee',
                      permissions: ['appointments:read', 'appointments:edit'],
                      employeeId: 1,
                    },
                  },
                },
              },
            },
          },
          '400': { description: 'Validation failed' },
          '401': { description: 'Invalid email or password' },
          '403': { description: 'User account is deactivated' },
        },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token (supports HttpOnly cookie or JSON body)',
        description:
          'For browser clients: reads mb_rt HttpOnly cookie (requires valid Origin header), rotates the token, updates both HttpOnly cookies (mb_sid and mb_rt), and omits raw tokens from JSON. For non-browser clients: pass { refreshToken } in the JSON body to receive rotated JSON tokens. Reusing an already-revoked token revokes the entire session family.',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthRefreshRequest' },
            },
          },
        },
        responses: {
          '200': { description: 'Tokens rotated successfully' },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing, invalid, expired, or reused refresh token' },
          '403': { description: 'Invalid Origin for cookie request or deactivated user' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Revoke refresh token(s) and clear HttpOnly auth cookies',
        description:
          'Revokes the refresh token (from body or mb_rt cookie) or all sessions when allDevices=true, and clears both HttpOnly cookies. Cookie-authenticated calls require a valid Origin header.',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthLogoutRequest' },
            },
          },
        },
        responses: {
          '200': { description: 'Logged out successfully and auth cookies cleared' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Invalid or missing Origin for cookie-authenticated request' },
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Get authenticated user profile, role, and permissions',
        responses: {
          '200': {
            description: 'Current user profile',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: { $ref: '#/components/schemas/AuthUser' },
                  },
                },
              },
            },
          },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/health': {
      get: {
        tags: ['Monitoring'],
        summary: 'Server and database health check',
        responses: {
          '200': {
            description: 'Server and Postgres database are healthy',
            content: {
              'application/json': {
                example: {
                  success: true,
                  message: 'Server is healthy',
                  data: {
                    uptimeSeconds: 120,
                    timestamp: '2026-12-20T16:20:00.000Z',
                    memory: { rssMb: 92.4, heapUsedMb: 28.5, heapTotalMb: 48.0 },
                    database: 'connected',
                    dbLatencyMs: 14.2,
                  },
                },
              },
            },
          },
          '503': {
            description: 'Database is unreachable',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/metrics': {
      get: {
        tags: ['Monitoring'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Lightweight in-memory runtime metrics snapshot (permission: monitoring:read)',
        responses: {
          '200': {
            description: 'Counters for HTTP requests, bookings, cancellations, reschedules, misses, and notifications',
          },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden (requires monitoring:read)' },
        },
      },
    },
    '/api/employees': {
      post: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Add a new employee (permission: employees:create)',
        description:
          'Admin-only endpoint that creates a technician dynamically and optionally provisions a linked employee login account when email + password are supplied.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateEmployeeRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Employee created',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Employee added successfully' },
                    data: { $ref: '#/components/schemas/Employee' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Validation failed',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
      get: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'List employees (permission: employees:read; employees see own record only)',
        parameters: [
          {
            name: 'serviceType',
            in: 'query',
            required: false,
            schema: { $ref: '#/components/schemas/ServiceType' },
          },
          {
            name: 'activeOnly',
            in: 'query',
            required: false,
            schema: { type: 'boolean' },
          },
        ],
        responses: {
          '200': {
            description: 'List of matching employees',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Employee' },
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid query parameters',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/employees/{id}': {
      get: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Get an employee by ID (permission: employees:read; employees own ID only)',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': {
            description: 'Employee details',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: { $ref: '#/components/schemas/Employee' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid employee ID',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden' },
          '404': {
            description: 'Employee not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
      delete: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Delete or soft-deactivate an employee (permission: employees:delete)',
        description:
          'Hard-deletes the employee when they have no appointments; otherwise soft-deactivates them (isActive=false) and disables their login account.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': { description: 'Employee deleted or deactivated' },
          '400': { description: 'Invalid employee ID' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden (requires employees:delete)' },
          '404': { description: 'Employee not found' },
        },
      },
    },
    '/api/employees/{id}/status': {
      patch: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Toggle employee active/present status (permission: employees:edit; own ID only for employees)',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateEmployeeStatusRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Employee status updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: { $ref: '#/components/schemas/Employee' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid employee ID or body',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Employee not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/employees/{id}/location': {
      patch: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Update employee live GPS location (permission: employees:edit; own ID only for employees)',
        description:
          'Called by the employee mobile app to report current latitude, longitude, and optional address. Stores lastLocationUpdatedAt so dispatch prefers fresh live GPS pings over older appointment locations when ranking the nearest available technician.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateEmployeeLocationRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Employee location updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Employee location updated successfully' },
                    data: { $ref: '#/components/schemas/Employee' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid employee ID or coordinate values',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Employee not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/employees/{id}/push-token': {
      patch: {
        tags: ['Employees'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Register or clear technician mobile push token (permission: employees:edit; own ID only for employees)',
        description:
          'Called by the technician mobile app on login (with ExpoPushToken) or logout (with null) so job assignments, reschedules, and cancellations trigger mobile push alerts alongside SMS.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateEmployeePushTokenRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Employee push token updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Employee push token registered successfully' },
                    data: { $ref: '#/components/schemas/Employee' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid employee ID or push token payload',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '403': {
            description: 'Forbidden: employees can only update their own push token',
          },
          '404': {
            description: 'Employee not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/appointments/my': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Get appointments assigned to the authenticated employee (permission: appointments:read)',
        description: 'Returns only appointments where employeeId matches the logged-in user’s employeeId.',
        responses: {
          '200': {
            description: 'Assigned appointments',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AppointmentWithEmployee' },
                    },
                  },
                },
              },
            },
          },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Account is not linked to an employee profile or lacks permission' },
        },
      },
    },
    '/api/appointments/availability': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Check available technicians ranked by nearest distance (admin, appointments:read)',
        description:
          'Finds active employees matching serviceType with no overlapping booking in [slotStart, slotEnd). When address or latitude/longitude are provided, candidates are ordered nearest-first using live employee GPS (if newer than their last appointment), then last attended appointment address, then base location, with general availability as fallback.',
        parameters: [
          {
            name: 'serviceType',
            in: 'query',
            required: true,
            schema: { $ref: '#/components/schemas/ServiceType' },
          },
          {
            name: 'slotStart',
            in: 'query',
            required: true,
            description: 'ISO-8601 datetime with timezone offset',
            schema: { type: 'string', format: 'date-time', example: '2026-12-25T14:00:00+05:30' },
          },
          {
            name: 'slotEnd',
            in: 'query',
            required: false,
            description: 'Optional ISO-8601 end time (defaults to DEFAULT_SLOT_WINDOW_MINUTES after slotStart)',
            schema: { type: 'string', format: 'date-time', example: '2026-12-25T15:00:00+05:30' },
          },
          {
            name: 'address',
            in: 'query',
            required: false,
            description: 'Customer service address (geocoded automatically when coords are omitted)',
            schema: { type: 'string', example: 'Kolathur, Chennai' },
          },
          {
            name: 'latitude',
            in: 'query',
            required: false,
            description: 'Customer latitude (provide together with longitude)',
            schema: { type: 'number', minimum: -90, maximum: 90, example: 13.124 },
          },
          {
            name: 'longitude',
            in: 'query',
            required: false,
            description: 'Customer longitude (provide together with latitude)',
            schema: { type: 'number', minimum: -180, maximum: 180, example: 80.2121 },
          },
        ],
        responses: {
          '200': {
            description: 'Availability result ordered nearest-first',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'object',
                      properties: {
                        serviceType: { $ref: '#/components/schemas/ServiceType' },
                        slotStart: { type: 'string', format: 'date-time' },
                        slotEnd: { type: 'string', format: 'date-time' },
                        available: { type: 'boolean', example: true },
                        availableCount: { type: 'integer', example: 2 },
                        bufferMinutes: { type: 'integer', example: 30 },
                        selectionStrategy: { $ref: '#/components/schemas/SelectionStrategy' },
                        availableEmployees: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/RankedAvailableEmployee' },
                        },
                        suggestedSlots: {
                          type: 'array',
                          description: 'Populated with up to 3 next open windows when available is false',
                          items: { $ref: '#/components/schemas/SuggestedSlot' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid query parameters',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/appointments': {
      post: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Book an appointment (permission: appointments:create)',
        description:
          'Serializes assignment per serviceType using a Postgres transaction-scoped advisory lock to prevent double-booking races. Supports idempotencyKey for safe retries and dispatches SMS/email notifications to both customer and technician outside the transaction.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateAppointmentRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Appointment booked and technician assigned',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Appointment booked successfully' },
                    data: {
                      type: 'object',
                      properties: {
                        appointment: { $ref: '#/components/schemas/AppointmentWithEmployee' },
                        assignment: { $ref: '#/components/schemas/AssignmentDetails' },
                        notifications: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/Notification' },
                        },
                        replayed: { type: 'boolean', example: false },
                      },
                    },
                  },
                },
              },
            },
          },
          '200': {
            description: 'Idempotent replay — existing booking returned for idempotencyKey',
          },
          '400': {
            description: 'Validation failed or malformed JSON body',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Referenced customerId not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '409': {
            description: 'No employee available for the requested service and time slot (returns suggestedSlots)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: false },
                    message: { type: 'string' },
                    data: {
                      type: 'object',
                      properties: {
                        suggestedSlots: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/SuggestedSlot' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'List appointments (permission: appointments:read; employees see only assigned appointments)',
        responses: {
          '200': {
            description: 'Appointments ordered newest first',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AppointmentWithEmployee' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/appointments/history': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Full appointment audit history for Admin Panel (admin only, appointments:read)',
        description:
          'Returns chronological change logs from appointment_events (booked, rescheduled with previous and new time slots/technicians, arrived, in_progress, completed, cancelled, and callerPhone).',
        parameters: [
          { name: 'appointmentId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'bookingCode', in: 'query', schema: { type: 'string', example: 'MB-4821' } },
          { name: 'eventType', in: 'query', schema: { type: 'string', enum: [...APPOINTMENT_EVENT_TYPES] } },
          { name: 'callerPhone', in: 'query', schema: { type: 'string', example: '+919812345678' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
        ],
        responses: {
          '200': {
            description: 'Audit history events fetched successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AppointmentEvent' },
                    },
                  },
                },
              },
            },
          },
          '403': { description: 'Forbidden: only admins can perform this action' },
        },
      },
    },
    '/api/appointments/{id}': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Get an appointment by ID with audit history (permission: appointments:read; employees own assigned only)',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': {
            description: 'Appointment details with assigned technician and history array',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      allOf: [
                        { $ref: '#/components/schemas/AppointmentWithEmployee' },
                        {
                          type: 'object',
                          properties: {
                            history: {
                              type: 'array',
                              items: { $ref: '#/components/schemas/AppointmentEvent' },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid appointment ID',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Appointment not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/appointments/by-phone': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'List appointments for a customer phone number (admin, appointments:read)',
        parameters: [
          {
            name: 'customerPhone',
            in: 'query',
            required: true,
            schema: { type: 'string', example: '+919812345678' },
          },
          {
            name: 'activeOnly',
            in: 'query',
            required: false,
            description: 'Defaults to true (pending, confirmed, arrived, in_progress)',
            schema: { type: 'boolean', default: true },
          },
        ],
        responses: {
          '200': { description: 'Matching customer appointments ordered by slotStart' },
          '400': {
            description: 'Invalid query parameters',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/appointments/{id}/history': {
      get: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Get audit history for a single appointment (permission: appointments:read; employees own assigned only)',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': {
            description: 'Ordered audit timeline for the appointment',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AppointmentEvent' },
                    },
                  },
                },
              },
            },
          },
          '403': { description: 'Forbidden: employees can only view history for their own assigned appointments' },
          '404': { description: 'Appointment not found' },
        },
      },
    },
    '/api/appointments/track/{trackingToken}': {
      get: {
        tags: ['Appointments'],
        summary: 'Public customer live appointment tracker (no authentication required)',
        description:
          'Fetches live technician assignment, timeline progress (booked -> arrived -> in_progress -> completed), arrival window, and technician GPS location using the unguessable trackingToken sent to the customer via WhatsApp/SMS/Email.',
        parameters: [
          {
            name: 'trackingToken',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
            description: 'Unguessable appointment tracking token',
          },
        ],
        responses: {
          '200': {
            description: 'Tracker payload returned successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Appointment tracker fetched successfully' },
                    data: { $ref: '#/components/schemas/AppointmentTracker' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid tracking token format',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Appointment tracker not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/api/appointments/{id}/reschedule': {
      patch: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Reschedule a pending/confirmed appointment (admin, appointments:edit)',
        description:
          'Moves an appointment to a new future arrival window (slotEnd optional). Optionally pass customerPhone to verify ownership. Keeps the same technician if free or reassigns to the nearest available technician.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                customerPhone: '+919812345678',
                slotStart: '2026-12-25T16:00:00+05:30',
                slotEnd: '2026-12-25T18:00:00+05:30',
              },
            },
          },
        },
        responses: {
          '200': { description: 'Appointment rescheduled or unchanged' },
          '400': { description: 'Invalid ID or arrival window' },
          '403': { description: 'Phone number does not match this appointment' },
          '404': { description: 'Appointment not found' },
          '409': { description: 'No availability (includes suggestedSlots) or status is arrived/in_progress/completed/cancelled' },
        },
      },
    },
    '/api/appointments/{id}/arrive': {
      patch: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Mark technician arrived at customer home (permission: appointments:edit; employees own assigned only)',
        description:
          'Called from the technician mobile app when reaching the customer home. Sets status to arrived (and arrivedAt), or moves straight to in_progress if startWork=true, and sends customer SMS/WhatsApp/Email tracker notifications.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  startWork: {
                    type: 'boolean',
                    default: false,
                    description: 'If true, marks arrived and immediately moves status to in_progress',
                  },
                },
              },
              example: { startWork: false },
            },
          },
        },
        responses: {
          '200': { description: 'Technician marked arrived (or in_progress) and customer notified' },
          '400': { description: 'Invalid ID or request body' },
          '403': { description: 'Employees can only update their own assigned appointments' },
          '404': { description: 'Appointment not found' },
          '409': { description: 'Appointment cannot be marked arrived in its current status' },
        },
      },
    },
    '/api/appointments/{id}/start': {
      patch: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Mark appointment as in_progress (permission: appointments:edit; employees own assigned only)',
        description: 'Records startedAt (and backfills arrivedAt if needed) and notifies the customer with the live tracker link. Technicians with arrived/in_progress appointments are treated as busy until completed.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': { description: 'Appointment marked as in_progress and customer notified' },
          '400': { description: 'Invalid ID' },
          '403': { description: 'Employees can only start their own assigned appointments' },
          '404': { description: 'Appointment not found' },
          '409': { description: 'Appointment cannot be started in its current status' },
        },
      },
    },
    '/api/appointments/{id}/complete': {
      patch: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Mark appointment as completed (permission: appointments:edit; employees own assigned only)',
        description: 'Called from the technician mobile app when work finishes. Records completedAt, notifies the customer with the completion summary link, and releases the technician for new bookings.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': { description: 'Appointment marked as completed and customer notified' },
          '400': { description: 'Invalid ID' },
          '403': { description: 'Employees can only complete their own assigned appointments' },
          '404': { description: 'Appointment not found' },
          '409': { description: 'Appointment cannot be completed in its current status' },
        },
      },
    },
    '/api/appointments/{id}/cancel': {
      patch: {
        tags: ['Appointments'],
        security: [{ BearerAuth: [] }, { CookieAuth: [] }],
        summary: 'Cancel an appointment (permission: appointments:delete)',
        description:
          'Atomically cancels an active appointment, frees the assigned technician slot, and notifies both the customer and the technician.',
        parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
        responses: {
          '200': {
            description: 'Appointment cancelled',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Appointment cancelled successfully' },
                    data: {
                      type: 'object',
                      properties: {
                        appointment: { $ref: '#/components/schemas/AppointmentWithEmployee' },
                        notifications: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/Notification' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid appointment ID',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '404': {
            description: 'Appointment not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
          '409': {
            description: 'Appointment is already cancelled or completed',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } } },
          },
        },
      },
    },
    '/mcp': {
      post: {
        tags: ['MCP'],
        security: [{ McpApiKey: [] }, {}],
        summary: 'Stateless Streamable HTTP MCP endpoint',
        description: [
          'Stateless Model Context Protocol (Streamable HTTP / JSON-RPC 2.0) endpoint for AI voice agents.',
          '',
          '### Registered Tools (11)',
          '| Tool | Read-Only | Purpose | Required Inputs |',
          '| :--- | :--- | :--- | :--- |',
          '| `get_caller_context` | Yes | Inspect calling SIP phone (`x-caller-phone`), match registered customer (any +91/10-digit format), and list active bookings | — |',
          '| `get_current_datetime` | Yes | Return current `Asia/Kolkata` date/time, weekday, and business hours | — |',
          '| `get_service_types` | Yes | List supported service categories & descriptions | — |',
          '| `find_customer` | Yes | Look up customer by `id`, `phone` (defaults to `x-caller-phone`), `email`, or `name` | At least one field (or `x-caller-phone`) |',
          '| `create_customer` | No | Create customer (idempotent by phone; defaults `phone` to `x-caller-phone` if present) | `name` (+ `phone` if no caller ID) |',
          '| `check_availability` | Yes | Rank free technicians nearest-first (`±30m` buffer, overrun-aware) | `serviceType`, `slotStart` |',
          '| `book_appointment` | No | Auto-assign nearest free tech, generate `MB-XXXX`, save `booked` audit log, support `idempotencyKey`, notify customer & tech | `serviceType`, `problem`, `slotStart` (+ contact/caller ID) |',
          '| `list_customer_appointments` | Yes | List bookings belonging to `customerPhone` (defaults to `x-caller-phone` if omitted) | `customerPhone` (or `x-caller-phone`) |',
          '| `get_appointment` | Yes | Fetch booking by `customerPhone` (or `x-caller-phone`) or `bookingCode` (+ optional `customerName` for different-number callers) | `customerPhone` or `bookingCode` |',
          '| `reschedule_appointment` | No | Move active booking, save `rescheduled` audit record (old & new slots/tech), notify both | `slotStart` + (`customerPhone` or `bookingCode`) |',
          '| `cancel_appointment` | No | Cancel active booking, save `cancelled` audit record, free slot, notify both | `customerPhone` or `bookingCode` |',
        ].join('\n'),
        parameters: [
          {
            name: 'Accept',
            in: 'header',
            required: true,
            description: 'Must accept both JSON and SSE streams per MCP Streamable HTTP spec',
            schema: {
              type: 'string',
              default: 'application/json, text/event-stream',
            },
          },
          {
            name: 'x-caller-phone',
            in: 'header',
            required: false,
            description: 'Optional SIP calling phone number forwarded by the LiveKit voice agent',
            schema: {
              type: 'string',
              example: '+918610390561',
            },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['jsonrpc', 'id', 'method'],
                properties: {
                  jsonrpc: { type: 'string', enum: ['2.0'], example: '2.0' },
                  id: { oneOf: [{ type: 'string' }, { type: 'integer' }], example: 1 },
                  method: {
                    type: 'string',
                    example: 'tools/call',
                    description: 'e.g. initialize, tools/list, tools/call',
                  },
                  params: { type: 'object' },
                },
              },
              examples: {
                initialize: {
                  summary: '1. Initialize MCP handshake',
                  value: {
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'initialize',
                    params: {
                      protocolVersion: '2025-03-26',
                      capabilities: {},
                      clientInfo: { name: 'voice-agent', version: '1.0.0' },
                    },
                  },
                },
                listTools: {
                  summary: '2. List all 9 registered tools',
                  value: {
                    jsonrpc: '2.0',
                    id: 2,
                    method: 'tools/list',
                    params: {},
                  },
                },
                checkAvailability: {
                  summary: '3. Check nearest plumber availability',
                  value: {
                    jsonrpc: '2.0',
                    id: 3,
                    method: 'tools/call',
                    params: {
                      name: 'check_availability',
                      arguments: {
                        serviceType: 'plumbing',
                        address: 'Kolathur, Chennai',
                        slotStart: '2026-12-25T10:00:00+05:30',
                      },
                    },
                  },
                },
                bookAppointment: {
                  summary: '4. Book appointment with idempotencyKey',
                  value: {
                    jsonrpc: '2.0',
                    id: 4,
                    method: 'tools/call',
                    params: {
                      name: 'book_appointment',
                      arguments: {
                        serviceType: 'plumbing',
                        customerName: 'Arun Kumar',
                        customerPhone: '+919812345678',
                        customerEmail: 'arun@example.com',
                        address: 'Kolathur, Chennai',
                        problem: 'Kitchen sink pipe leaking',
                        slotStart: '2026-12-25T10:00:00+05:30',
                        idempotencyKey: 'call-9f2c1a-booking-1',
                      },
                    },
                  },
                },
                listCustomerAppointments: {
                  summary: '5. List caller active bookings',
                  value: {
                    jsonrpc: '2.0',
                    id: 5,
                    method: 'tools/call',
                    params: {
                      name: 'list_customer_appointments',
                      arguments: {
                        customerPhone: '+919812345678',
                        activeOnly: true,
                      },
                    },
                  },
                },
                rescheduleAppointment: {
                  summary: '6. Reschedule appointment with phone verification',
                  value: {
                    jsonrpc: '2.0',
                    id: 6,
                    method: 'tools/call',
                    params: {
                      name: 'reschedule_appointment',
                      arguments: {
                        customerPhone: '+919812345678',
                        bookingCode: 'MB-4821',
                        slotStart: '2026-12-25T16:00:00+05:30',
                        slotEnd: '2026-12-25T18:00:00+05:30',
                      },
                    },
                  },
                },
                cancelAppointment: {
                  summary: '7. Cancel appointment with phone verification',
                  value: {
                    jsonrpc: '2.0',
                    id: 7,
                    method: 'tools/call',
                    params: {
                      name: 'cancel_appointment',
                      arguments: {
                        customerPhone: '+919812345678',
                        bookingCode: 'MB-4821',
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'JSON-RPC MCP response (SSE event stream or JSON)',
            content: {
              'text/event-stream': {
                example:
                  'event: message\ndata: {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"{\\"ok\\":true,\\"message\\":\\"Appointment MB-4821 booked...\\"}"}]}}',
              },
              'application/json': {
                example: {
                  jsonrpc: '2.0',
                  id: 2,
                  result: { tools: [] },
                },
              },
            },
          },
          '500': { description: 'Internal MCP server error' },
        },
      },
      get: {
        tags: ['MCP'],
        summary: 'Not allowed on stateless MCP endpoint',
        responses: { '405': { description: 'Method not allowed' } },
      },
      delete: {
        tags: ['MCP'],
        summary: 'Not allowed on stateless MCP endpoint',
        responses: { '405': { description: 'Method not allowed' } },
      },
    },
  },
};
