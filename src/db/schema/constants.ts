export const SERVICE_TYPES = [
  'plumbing',
  'electrical',
  'carpentry',
  'appliance_repair',
  'general',
] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];

export interface ServiceTypeInfo {
  code: ServiceType;
  label: string;
  description: string;
}

export const SERVICE_TYPE_CATALOG: readonly ServiceTypeInfo[] = [
  {
    code: 'plumbing',
    label: 'Plumbing',
    description: 'Leaks, pipe repairs, clogs, faucets, water heaters, and bathroom fittings.',
  },
  {
    code: 'electrical',
    label: 'Electrical',
    description: 'Wiring, switches, outlets, circuit breakers, lighting, and fan installations.',
  },
  {
    code: 'carpentry',
    label: 'Carpentry',
    description: 'Doors, locks, hinges, shelves, furniture repairs, and woodwork.',
  },
  {
    code: 'appliance_repair',
    label: 'Appliance Repair',
    description: 'Repairs and servicing for AC units, refrigerators, washing machines, and home appliances.',
  },
  {
    code: 'general',
    label: 'General Maintenance',
    description: 'Minor household fixes, mounting, inspections, and miscellaneous handyman tasks.',
  },
];

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_EVENT_TYPES = [
  'booked',
  'rescheduled',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type AppointmentEventType = (typeof APPOINTMENT_EVENT_TYPES)[number];

export const APPOINTMENT_EVENT_ACTORS = [
  'admin',
  'employee',
  'customer',
  'mcp',
  'system',
] as const;

export type AppointmentEventActor = (typeof APPOINTMENT_EVENT_ACTORS)[number];

export const NOTIFICATION_CHANNELS = ['sms', 'whatsapp', 'email', 'push'] as const;

export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const PUSH_PLATFORMS = ['expo', 'fcm', 'apns'] as const;

export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export const NOTIFICATION_RECIPIENT_ROLES = ['customer', 'technician'] as const;

export type NotificationRecipientRole = (typeof NOTIFICATION_RECIPIENT_ROLES)[number];

export const NOTIFICATION_STATUSES = ['pending', 'sent', 'failed'] as const;

export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
