import { logger } from './logger.js';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;
const GEOCODE_TIMEOUT_MS = 3000;
const MAX_CACHE_SIZE = 500;

const geocodeCache = new Map<string, Coordinates>();

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export const calculateDistanceKm = (from: Coordinates, to: Coordinates): number => {
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);

  const startLat = toRadians(from.latitude);
  const endLat = toRadians(to.latitude);

  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(startLat) * Math.cos(endLat) * Math.sin(deltaLon / 2) ** 2;

  const centralAngle = 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  const distance = EARTH_RADIUS_KM * centralAngle;

  return Math.round(distance * 100) / 100;
};

const rememberCoordinates = (cacheKey: string, coords: Coordinates): void => {
  if (geocodeCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = geocodeCache.keys().next().value;
    if (oldestKey !== undefined) {
      geocodeCache.delete(oldestKey);
    }
  }

  geocodeCache.set(cacheKey, coords);
};

export const geocodeAddress = async (address: string): Promise<Coordinates | null> => {
  const trimmedAddress = address.trim();
  if (!trimmedAddress) {
    return null;
  }

  const cacheKey = trimmedAddress.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const queryUrl = new URL('https://nominatim.openstreetmap.org/search');
    queryUrl.searchParams.set('q', trimmedAddress);
    queryUrl.searchParams.set('format', 'json');
    queryUrl.searchParams.set('limit', '1');

    const response = await fetch(queryUrl, {
      headers: {
        'User-Agent': 'mrbooker-server/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });

    if (!response.ok) {
      logger.warn(
        { event: 'geo.geocode_http_error', address: trimmedAddress, status: response.status },
        'Geocoding service returned non-OK status; falling back without distance',
      );
      return null;
    }

    const results = (await response.json()) as Array<{ lat?: string; lon?: string }>;
    const firstMatch = results[0];
    const latitude = firstMatch?.lat ? Number(firstMatch.lat) : Number.NaN;
    const longitude = firstMatch?.lon ? Number(firstMatch.lon) : Number.NaN;

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      logger.debug(
        { event: 'geo.geocode_not_found', address: trimmedAddress },
        'No coordinates found for address',
      );
      return null;
    }

    const coords: Coordinates = { latitude, longitude };
    rememberCoordinates(cacheKey, coords);
    return coords;
  } catch (error) {
    logger.warn(
      { event: 'geo.geocode_failed', address: trimmedAddress, err: error },
      'Geocoding lookup failed; falling back without distance',
    );
    return null;
  }
};

export const resolveCoordinates = async (
  address?: string | null,
  explicitLatitude?: number | null,
  explicitLongitude?: number | null,
): Promise<Coordinates | null> => {
  if (
    explicitLatitude !== undefined &&
    explicitLatitude !== null &&
    explicitLongitude !== undefined &&
    explicitLongitude !== null
  ) {
    return {
      latitude: explicitLatitude,
      longitude: explicitLongitude,
    };
  }

  if (!address) {
    return null;
  }

  return geocodeAddress(address);
};
