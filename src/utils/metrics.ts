export interface RuntimeMetrics {
  totalRequests: number;
  requestsByClass: {
    '2xx': number;
    '3xx': number;
    '4xx': number;
    '5xx': number;
  };
  appointmentsBooked: number;
  appointmentsRescheduled: number;
  appointmentsCancelled: number;
  availabilityMisses: number;
  notificationsSent: number;
  notificationsFailed: number;
}

const counters: RuntimeMetrics = {
  totalRequests: 0,
  requestsByClass: {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0,
  },
  appointmentsBooked: 0,
  appointmentsRescheduled: 0,
  appointmentsCancelled: 0,
  availabilityMisses: 0,
  notificationsSent: 0,
  notificationsFailed: 0,
};

export const recordHttpRequest = (statusCode: number): void => {
  counters.totalRequests += 1;

  if (statusCode >= 500) {
    counters.requestsByClass['5xx'] += 1;
  } else if (statusCode >= 400) {
    counters.requestsByClass['4xx'] += 1;
  } else if (statusCode >= 300) {
    counters.requestsByClass['3xx'] += 1;
  } else {
    counters.requestsByClass['2xx'] += 1;
  }
};

export const recordAppointmentBooked = (): void => {
  counters.appointmentsBooked += 1;
};

export const recordAppointmentRescheduled = (): void => {
  counters.appointmentsRescheduled += 1;
};

export const recordAppointmentCancelled = (): void => {
  counters.appointmentsCancelled += 1;
};

export const recordAvailabilityMiss = (): void => {
  counters.availabilityMisses += 1;
};

export const recordNotificationResult = (sent: boolean): void => {
  if (sent) {
    counters.notificationsSent += 1;
  } else {
    counters.notificationsFailed += 1;
  }
};

const bytesToMegabytes = (bytes: number): number =>
  Math.round((bytes / (1024 * 1024)) * 100) / 100;

export const getMemorySnapshot = () => {
  const usage = process.memoryUsage();
  return {
    rssMb: bytesToMegabytes(usage.rss),
    heapUsedMb: bytesToMegabytes(usage.heapUsed),
    heapTotalMb: bytesToMegabytes(usage.heapTotal),
  };
};

export const getMetricsSnapshot = () => ({
  uptimeSeconds: Math.round(process.uptime()),
  timestamp: new Date().toISOString(),
  memory: getMemorySnapshot(),
  counters: {
    ...counters,
    requestsByClass: { ...counters.requestsByClass },
  },
});
