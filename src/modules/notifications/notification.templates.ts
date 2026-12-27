import { env } from '../../config/env.js';
import { formatTimeWindow } from '../../utils/date.js';
import type {
  AppointmentNotificationContext,
  RescheduleNotificationContext,
} from './notification.types.js';

export interface CustomerMessageTemplates {
  sms: string;
  whatsapp: string;
  emailSubject: string;
  emailText: string;
  emailHtml: string;
}

export interface TechnicianMessageTemplates {
  sms: string;
  pushTitle: string;
  pushBody: string;
  pushData: Record<string, unknown>;
}

type EmailTone = 'indigo' | 'teal' | 'amber' | 'emerald' | 'slate';
type TrackerStepKey = 'booked' | 'arrived' | 'in_progress' | 'completed';

const TONE_STYLES: Record<
  EmailTone,
  { badgeBg: string; badgeText: string; accent: string }
> = {
  indigo: { badgeBg: '#eef2ff', badgeText: '#3730a3', accent: '#2563eb' },
  teal: { badgeBg: '#e6fffa', badgeText: '#0f766e', accent: '#0d9488' },
  amber: { badgeBg: '#fef3c7', badgeText: '#92400e', accent: '#d97706' },
  emerald: { badgeBg: '#ecfdf5', badgeText: '#065f46', accent: '#059669' },
  slate: { badgeBg: '#f3f4f6', badgeText: '#374151', accent: '#4b5563' },
};

const TRACKER_STEPS: ReadonlyArray<{ key: TrackerStepKey; label: string }> = [
  { key: 'booked', label: 'Booked' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
];

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const formatServiceLabel = (serviceType: string): string =>
  serviceType
    .split('_')
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part))
    .join(' ');

const getInitials = (fullName: string): string => {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MB';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
};

export const buildTrackingUrl = (trackingToken: string): string => {
  const baseUrl = (
    env.TRACKING_BASE_URL ?? `http://localhost:${env.PORT}/api/appointments/track`
  ).replace(/\/+$/, '');

  return `${baseUrl}/${trackingToken}`;
};

interface EmailLayoutOptions {
  preheader: string;
  bookingCode: string;
  statusBadge: string;
  tone: EmailTone;
  heading: string;
  intro: string;
  currentStep?: TrackerStepKey;
  technician?: {
    name: string;
    phone: string;
    roleLabel: string;
  };
  arrivalWindow?: string;
  details: ReadonlyArray<{ label: string; value: string }>;
  tipText?: string;
  ctaLabel?: string;
  trackingUrl?: string;
  footerNote?: string;
}

const renderProgressStrip = (
  currentStep: TrackerStepKey,
  accentColor: string,
): string => {
  const activeIdx = TRACKER_STEPS.findIndex((step) => step.key === currentStep);

  const cells = TRACKER_STEPS.map((step, index) => {
    const isCompleted = index < activeIdx || currentStep === 'completed';
    const isCurrent = index === activeIdx && currentStep !== 'completed';
    const dotBg = isCompleted || isCurrent ? accentColor : '#d1d5db';
    const textColor = isCompleted || isCurrent ? '#111827' : '#9ca3af';
    const weight = isCurrent || isCompleted ? '600' : '400';

    return `<td align="center" width="25%" style="padding:10px 4px 4px;vertical-align:top;">
      <div style="width:20px;height:20px;line-height:20px;border-radius:999px;background:${dotBg};color:#ffffff;font-size:11px;font-weight:700;margin:0 auto 6px;">${
        isCompleted ? '&#10003;' : index + 1
      }</div>
      <div style="font-size:11px;line-height:1.2;color:${textColor};font-weight:${weight};">${escapeHtml(
        step.label,
      )}</div>
    </td>`;
  }).join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">
    <tr>${cells}</tr>
  </table>`;
};

const renderTechnicianCard = (
  technician: { name: string; phone: string; roleLabel: string },
  accentColor: string,
): string => {
  const initials = getInitials(technician.name);
  const telHref = `tel:${technician.phone.replace(/[^\d+]/g, '')}`;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #e5e7eb;border-radius:10px;background:#ffffff;">
    <tr>
      <td style="padding:14px 16px;width:54px;vertical-align:middle;">
        <div style="width:44px;height:44px;line-height:44px;border-radius:999px;background:${accentColor};color:#ffffff;font-size:15px;font-weight:700;text-align:center;">${escapeHtml(
          initials,
        )}</div>
      </td>
      <td style="padding:14px 12px 14px 4px;vertical-align:middle;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#6b7280;font-weight:600;">Verified ${escapeHtml(
          technician.roleLabel,
        )}</div>
        <div style="font-size:15px;font-weight:700;color:#111827;margin:2px 0;">${escapeHtml(
          technician.name,
        )}</div>
        <a href="${escapeHtml(telHref)}" style="font-size:13px;color:${accentColor};text-decoration:none;font-weight:600;">${escapeHtml(
          technician.phone,
        )}</a>
      </td>
    </tr>
  </table>`;
};

const renderEmailHtml = ({
  preheader,
  bookingCode,
  statusBadge,
  tone,
  heading,
  intro,
  currentStep,
  technician,
  arrivalWindow,
  details,
  tipText,
  ctaLabel,
  trackingUrl,
  footerNote,
}: EmailLayoutOptions): string => {
  const palette = TONE_STYLES[tone];

  const arrivalHighlight = arrivalWindow
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid ${palette.accent};border-radius:8px;">
        <tr>
          <td style="padding:12px 16px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;font-weight:600;">Arrival Window</div>
            <div style="font-size:16px;font-weight:700;color:#0f172a;margin-top:3px;">${escapeHtml(
              arrivalWindow,
            )}</div>
          </td>
        </tr>
      </table>`
    : '';

  const progressBlock = currentStep ? renderProgressStrip(currentStep, palette.accent) : '';
  const technicianBlock = technician ? renderTechnicianCard(technician, palette.accent) : '';

  const detailRows = details
    .map(
      ({ label, value }) => `<tr>
        <td style="padding:10px 14px;border-bottom:1px solid #f1f5f9;color:#64748b;font-size:13px;width:36%;vertical-align:top;">${escapeHtml(
          label,
        )}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #f1f5f9;color:#0f172a;font-size:13px;font-weight:600;vertical-align:top;">${escapeHtml(
          value,
        )}</td>
      </tr>`,
    )
    .join('');

  const tipBlock = tipText
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 0;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;">
        <tr>
          <td style="padding:12px 14px;font-size:13px;line-height:1.45;color:#92400e;">
            <strong>Quick prep:</strong> ${escapeHtml(tipText)}
          </td>
        </tr>
      </table>`
    : '';

  const ctaBlock = trackingUrl
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;">
        <tr>
          <td align="center">
            <a href="${escapeHtml(
              trackingUrl,
            )}" target="_blank" style="display:inline-block;background:${
              palette.accent
            };color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:8px;font-size:14px;font-weight:600;">${escapeHtml(
              ctaLabel ?? 'Track Live Status',
            )}</a>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding-top:10px;font-size:12px;color:#6b7280;word-break:break-all;">
            Or open: <a href="${escapeHtml(trackingUrl)}" style="color:${
              palette.accent
            };">${escapeHtml(trackingUrl)}</a>
          </td>
        </tr>
      </table>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">${escapeHtml(
    preheader,
  )}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;">
    <tr>
      <td align="center" style="padding:28px 14px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="padding:18px 24px;border-bottom:1px solid #f1f5f9;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:18px;font-weight:800;letter-spacing:-0.3px;color:#0f172a;">
                    Mr. Booker<span style="color:${palette.accent};">.</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;background:#f1f5f9;color:#334155;font-size:12px;font-weight:700;padding:4px 10px;border-radius:6px;">#${escapeHtml(
                      bookingCode,
                    )}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <div style="display:inline-block;background:${palette.badgeBg};color:${
                palette.badgeText
              };font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;padding:5px 11px;border-radius:999px;margin-bottom:12px;">${escapeHtml(
                statusBadge,
              )}</div>
              <h1 style="margin:0 0 8px;font-size:22px;line-height:1.3;color:#0f172a;">${escapeHtml(
                heading,
              )}</h1>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#475569;">${escapeHtml(
                intro,
              )}</p>
              ${progressBlock}
              ${arrivalHighlight}
              ${technicianBlock}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
                <tbody>${detailRows}</tbody>
              </table>
              ${tipBlock}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;background:#f8fafc;border-top:1px solid #f1f5f9;font-size:12px;line-height:1.5;color:#64748b;">
              ${
                footerNote
                  ? `<div style="margin-bottom:6px;color:#475569;">${escapeHtml(footerNote)}</div>`
                  : ''
              }
              <div>Mr. Booker Home Services &middot; Automated booking &amp; arrival update</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

export const buildBookedTemplates = (
  context: AppointmentNotificationContext,
): { customer: CustomerMessageTemplates; technician: TechnicianMessageTemplates } => {
  const arrivalWindow = formatTimeWindow(context.slotStart, context.slotEnd);
  const serviceLabel = formatServiceLabel(context.serviceType);
  const trackingUrl = buildTrackingUrl(context.trackingToken);

  const customerSms =
    `Mr. Booker: ${serviceLabel} (${context.bookingCode}) confirmed! ` +
    `${context.employeeName} (${context.employeePhone}) arrives ${arrivalWindow}. Track: ${trackingUrl}`;

  const customerWhatsApp = [
    `Hi ${context.customerName}, your ${serviceLabel} visit (${context.bookingCode}) is confirmed!`,
    `${context.employeeName} (${context.employeePhone}) will arrive ${arrivalWindow}.`,
    `Track live: ${trackingUrl}`,
  ].join('\n');

  const emailSubject = `Confirmed: ${serviceLabel} (${context.bookingCode}) – ${arrivalWindow}`;
  const emailIntro = `Hi ${context.customerName}, your ${serviceLabel.toLowerCase()} appointment is fixed and a verified technician has been assigned.`;

  const technicianSms =
    `New ${serviceLabel} job (${context.bookingCode}): ${context.customerName} (${context.customerPhone}), ` +
    `${context.address}. Window: ${arrivalWindow}. Issue: ${context.problem}.`;

  return {
    customer: {
      sms: customerSms,
      whatsapp: customerWhatsApp,
      emailSubject,
      emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nTechnician: ${context.employeeName} (${context.employeePhone})\nArrival Window: ${arrivalWindow}\nAddress: ${context.address}\nTrack live: ${trackingUrl}`,
      emailHtml: renderEmailHtml({
        preheader: `${context.employeeName} will arrive ${arrivalWindow}. Track live status.`,
        bookingCode: context.bookingCode,
        statusBadge: 'Booking Confirmed',
        tone: 'indigo',
        heading: `Your ${serviceLabel} Visit Is Confirmed`,
        intro: emailIntro,
        currentStep: 'booked',
        arrivalWindow,
        technician: {
          name: context.employeeName,
          phone: context.employeePhone,
          roleLabel: `${serviceLabel} Specialist`,
        },
        details: [
          { label: 'Service', value: serviceLabel },
          { label: 'Address', value: context.address },
          { label: 'Issue', value: context.problem },
        ],
        tipText:
          'Please keep the work area accessible and pets secured before your technician arrives.',
        ctaLabel: 'Track Technician Live',
        trackingUrl,
        footerNote: `Need to reschedule or cancel? Quote booking code ${context.bookingCode}.`,
      }),
    },
    technician: {
      sms: technicianSms,
      pushTitle: `New ${serviceLabel} Job (${context.bookingCode})`,
      pushBody: `${context.customerName} • ${arrivalWindow} • ${context.address}`,
      pushData: {
        event: 'appointment.booked',
        appointmentId: context.appointmentId,
        bookingCode: context.bookingCode,
        serviceType: context.serviceType,
        status: 'confirmed',
      },
    },
  };
};

export const buildRescheduledTemplates = (
  context: RescheduleNotificationContext,
): {
  customer: CustomerMessageTemplates;
  technicianAssigned: TechnicianMessageTemplates;
  technicianPrevious?: TechnicianMessageTemplates;
} => {
  const previousWindow = formatTimeWindow(context.previousSlotStart, context.previousSlotEnd);
  const newWindow = formatTimeWindow(context.slotStart, context.slotEnd);
  const serviceLabel = formatServiceLabel(context.serviceType);
  const trackingUrl = buildTrackingUrl(context.trackingToken);
  const wasReassigned = context.previousEmployee !== undefined;

  const customerSms =
    `Mr. Booker: ${context.bookingCode} moved to ${newWindow} with ${context.employeeName} (${context.employeePhone}). Track: ${trackingUrl}`;

  const customerWhatsApp = [
    `Hi ${context.customerName}, your ${serviceLabel} visit (${context.bookingCode}) is rescheduled to ${newWindow}.`,
    `Technician: ${context.employeeName} (${context.employeePhone}).`,
    `Track live: ${trackingUrl}`,
  ].join('\n');

  const emailSubject = `Rescheduled: ${serviceLabel} (${context.bookingCode}) – ${newWindow}`;
  const emailIntro = `Hi ${context.customerName}, your ${serviceLabel.toLowerCase()} appointment has been moved to the new arrival window below.`;

  const assignedTechnicianSms = wasReassigned
    ? `New rescheduled ${serviceLabel} job (${context.bookingCode}): ${context.customerName} (${context.customerPhone}), ${context.address}. Window: ${newWindow}.`
    : `Rescheduled ${context.bookingCode}: moved from ${previousWindow} to ${newWindow}. Customer: ${context.customerName} (${context.customerPhone}), ${context.address}.`;

  const previousTechnicianSms = context.previousEmployee
    ? `Job ${context.bookingCode} (${previousWindow}) has been reassigned. Your slot is now free.`
    : undefined;

  return {
    customer: {
      sms: customerSms,
      whatsapp: customerWhatsApp,
      emailSubject,
      emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nPrevious Window: ${previousWindow}\nNew Window: ${newWindow}\nTechnician: ${context.employeeName} (${context.employeePhone})\nTrack live: ${trackingUrl}`,
      emailHtml: renderEmailHtml({
        preheader: `New arrival window: ${newWindow} with ${context.employeeName}.`,
        bookingCode: context.bookingCode,
        statusBadge: 'Rescheduled',
        tone: 'indigo',
        heading: 'Your Appointment Was Rescheduled',
        intro: emailIntro,
        currentStep: 'booked',
        arrivalWindow: newWindow,
        technician: {
          name: context.employeeName,
          phone: context.employeePhone,
          roleLabel: `${serviceLabel} Specialist`,
        },
        details: [
          { label: 'Service', value: serviceLabel },
          { label: 'Previous Window', value: previousWindow },
          { label: 'Address', value: context.address },
        ],
        tipText:
          'Please ensure someone is available at the service address during the updated window.',
        ctaLabel: 'Track Technician Live',
        trackingUrl,
        footerNote: `Quote booking code ${context.bookingCode} for any further changes.`,
      }),
    },
    technicianAssigned: {
      sms: assignedTechnicianSms,
      pushTitle: wasReassigned
        ? `New Rescheduled Job (${context.bookingCode})`
        : `Schedule Updated (${context.bookingCode})`,
      pushBody: `${context.customerName} • ${newWindow} • ${context.address}`,
      pushData: {
        event: 'appointment.rescheduled',
        appointmentId: context.appointmentId,
        bookingCode: context.bookingCode,
        serviceType: context.serviceType,
        status: 'confirmed',
      },
    },
    ...(previousTechnicianSms
      ? {
          technicianPrevious: {
            sms: previousTechnicianSms,
            pushTitle: `Job Reassigned (${context.bookingCode})`,
            pushBody: `Your ${previousWindow} slot has been freed.`,
            pushData: {
              event: 'appointment.reassigned_away',
              appointmentId: context.appointmentId,
              bookingCode: context.bookingCode,
            },
          },
        }
      : {}),
  };
};

export const buildArrivedTemplates = (
  context: AppointmentNotificationContext,
  startedImmediately: boolean,
): CustomerMessageTemplates => {
  const serviceLabel = formatServiceLabel(context.serviceType);
  const trackingUrl = buildTrackingUrl(context.trackingToken);
  const statusLabel = startedImmediately ? 'Arrived & Started' : 'Technician Arrived';

  const sms = startedImmediately
    ? `Mr. Booker: ${context.employeeName} has arrived and started your ${serviceLabel} job (${context.bookingCode}). Track: ${trackingUrl}`
    : `Mr. Booker: ${context.employeeName} (${context.employeePhone}) has arrived at your home for ${context.bookingCode}. Track: ${trackingUrl}`;

  const whatsapp = startedImmediately
    ? [
        `Hi ${context.customerName}, ${context.employeeName} has arrived and started your ${serviceLabel} visit (${context.bookingCode}).`,
        `Live tracker: ${trackingUrl}`,
      ].join('\n')
    : [
        `Hi ${context.customerName}, ${context.employeeName} (${context.employeePhone}) has arrived at your home for ${context.bookingCode}.`,
        `Live tracker: ${trackingUrl}`,
      ].join('\n');

  const emailSubject = `${statusLabel}: ${context.employeeName} is at your door (${context.bookingCode})`;
  const emailIntro = startedImmediately
    ? `${context.employeeName} has arrived at ${context.address} and started work on your ${serviceLabel.toLowerCase()} service.`
    : `${context.employeeName} has reached ${context.address} for your ${serviceLabel.toLowerCase()} appointment.`;

  return {
    sms,
    whatsapp,
    emailSubject,
    emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nTechnician: ${context.employeeName} (${context.employeePhone})\nTrack live: ${trackingUrl}`,
    emailHtml: renderEmailHtml({
      preheader: `${context.employeeName} is at your service address.`,
      bookingCode: context.bookingCode,
      statusBadge: statusLabel,
      tone: 'teal',
      heading: startedImmediately
        ? 'Your Technician Arrived & Started Work'
        : 'Your Technician Has Arrived',
      intro: emailIntro,
      currentStep: startedImmediately ? 'in_progress' : 'arrived',
      technician: {
        name: context.employeeName,
        phone: context.employeePhone,
        roleLabel: `${serviceLabel} Specialist`,
      },
      details: [
        { label: 'Service', value: serviceLabel },
        { label: 'Address', value: context.address },
        { label: 'Status', value: statusLabel },
      ],
      ctaLabel: 'View Live Tracker',
      trackingUrl,
    }),
  };
};

export const buildInProgressTemplates = (
  context: AppointmentNotificationContext,
): CustomerMessageTemplates => {
  const serviceLabel = formatServiceLabel(context.serviceType);
  const trackingUrl = buildTrackingUrl(context.trackingToken);

  const sms = `Mr. Booker: ${context.employeeName} started your ${serviceLabel} job (${context.bookingCode}). Track: ${trackingUrl}`;
  const whatsapp = [
    `Hi ${context.customerName}, ${context.employeeName} has started your ${serviceLabel} work (${context.bookingCode}).`,
    `Live tracker: ${trackingUrl}`,
  ].join('\n');

  const emailSubject = `In Progress: ${serviceLabel} (${context.bookingCode})`;
  const emailIntro = `${context.employeeName} has started working on your ${serviceLabel.toLowerCase()} appointment.`;

  return {
    sms,
    whatsapp,
    emailSubject,
    emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nTechnician: ${context.employeeName} (${context.employeePhone})\nTrack live: ${trackingUrl}`,
    emailHtml: renderEmailHtml({
      preheader: `${context.employeeName} is now working on your ${serviceLabel.toLowerCase()} service.`,
      bookingCode: context.bookingCode,
      statusBadge: 'In Progress',
      tone: 'amber',
      heading: 'Work Is Now In Progress',
      intro: emailIntro,
      currentStep: 'in_progress',
      technician: {
        name: context.employeeName,
        phone: context.employeePhone,
        roleLabel: `${serviceLabel} Specialist`,
      },
      details: [
        { label: 'Service', value: serviceLabel },
        { label: 'Address', value: context.address },
        { label: 'Status', value: 'Work In Progress' },
      ],
      ctaLabel: 'View Live Tracker',
      trackingUrl,
    }),
  };
};

export const buildCompletedTemplates = (
  context: AppointmentNotificationContext,
): CustomerMessageTemplates => {
  const serviceLabel = formatServiceLabel(context.serviceType);
  const trackingUrl = buildTrackingUrl(context.trackingToken);

  const sms = `Mr. Booker: Your ${serviceLabel} job (${context.bookingCode}) is complete! Summary: ${trackingUrl}`;
  const whatsapp = [
    `Hi ${context.customerName}, your ${serviceLabel} visit (${context.bookingCode}) is complete! Thanks for choosing Mr. Booker.`,
    `Summary: ${trackingUrl}`,
  ].join('\n');

  const emailSubject = `Completed: ${serviceLabel} (${context.bookingCode}) | Mr. Booker`;
  const emailIntro = `Thank you for choosing Mr. Booker! Your ${serviceLabel.toLowerCase()} visit with ${context.employeeName} has been marked completed.`;

  return {
    sms,
    whatsapp,
    emailSubject,
    emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nTechnician: ${context.employeeName}\nSummary: ${trackingUrl}`,
    emailHtml: renderEmailHtml({
      preheader: `Your ${serviceLabel.toLowerCase()} visit (${context.bookingCode}) is complete.`,
      bookingCode: context.bookingCode,
      statusBadge: 'Completed',
      tone: 'emerald',
      heading: 'Your Service Is Complete',
      intro: emailIntro,
      currentStep: 'completed',
      technician: {
        name: context.employeeName,
        phone: context.employeePhone,
        roleLabel: `${serviceLabel} Specialist`,
      },
      details: [
        { label: 'Service', value: serviceLabel },
        { label: 'Address', value: context.address },
        { label: 'Status', value: 'Completed' },
      ],
      ctaLabel: 'View Service Summary',
      trackingUrl,
      footerNote: 'Thank you for trusting Mr. Booker Home Services.',
    }),
  };
};

export const buildCancelledTemplates = (
  context: AppointmentNotificationContext,
): { customer: CustomerMessageTemplates; technician: TechnicianMessageTemplates } => {
  const arrivalWindow = formatTimeWindow(context.slotStart, context.slotEnd);
  const serviceLabel = formatServiceLabel(context.serviceType);

  const customerSms = `Mr. Booker: Your ${serviceLabel} visit (${context.bookingCode}) for ${arrivalWindow} has been cancelled.`;
  const customerWhatsApp = `Hi ${context.customerName}, your ${serviceLabel} visit (${context.bookingCode}) for ${arrivalWindow} has been cancelled. Call us anytime to rebook.`;

  const emailSubject = `Cancelled: ${serviceLabel} (${context.bookingCode})`;
  const emailIntro = `Hi ${context.customerName}, your ${serviceLabel.toLowerCase()} appointment scheduled for ${arrivalWindow} has been cancelled.`;

  const technicianSms = `Cancelled: ${context.bookingCode} (${serviceLabel}) at ${context.address} for ${arrivalWindow}. Your slot is now free.`;

  return {
    customer: {
      sms: customerSms,
      whatsapp: customerWhatsApp,
      emailSubject,
      emailText: `${emailIntro}\n\nBooking Code: ${context.bookingCode}\nScheduled Window: ${arrivalWindow}`,
      emailHtml: renderEmailHtml({
        preheader: `Appointment ${context.bookingCode} has been cancelled.`,
        bookingCode: context.bookingCode,
        statusBadge: 'Cancelled',
        tone: 'slate',
        heading: 'Appointment Cancelled',
        intro: emailIntro,
        details: [
          { label: 'Service', value: serviceLabel },
          { label: 'Scheduled Window', value: arrivalWindow },
          { label: 'Address', value: context.address },
        ],
        footerNote: 'Call us anytime whenever you would like to book a new visit.',
      }),
    },
    technician: {
      sms: technicianSms,
      pushTitle: `Job Cancelled (${context.bookingCode})`,
      pushBody: `${serviceLabel} at ${context.address} (${arrivalWindow}) was cancelled.`,
      pushData: {
        event: 'appointment.cancelled',
        appointmentId: context.appointmentId,
        bookingCode: context.bookingCode,
        status: 'cancelled',
      },
    },
  };
};
