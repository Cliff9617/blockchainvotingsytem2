/**
 * Location Verification Service
 * High-Accuracy Browser GPS + OpenStreetMap Nominatim Reverse Geocoding
 * + Server/Client IP Geolocation + Kenyan 47-County Mapping.
 *
 * Supports out-of-county voters: e.g. a Kenyan whose National ID back reads
 * "District of Birth / Place of Issue: Mombasa" but who currently resides and
 * is registering/voting from Mandera.
 */

const KENYA_COUNTY_CENTROIDS = [
  { county: 'Mombasa', lat: -4.0435, lng: 39.6682 },
  { county: 'Kwale', lat: -4.1737, lng: 39.4606 },
  { county: 'Kilifi', lat: -3.6305, lng: 39.8499 },
  { county: 'Tana River', lat: -1.5000, lng: 40.0333 },
  { county: 'Lamu', lat: -2.2717, lng: 40.9020 },
  { county: 'Taita Taveta', lat: -3.3161, lng: 38.4850 },
  { county: 'Garissa', lat: -0.4536, lng: 39.6401 },
  { county: 'Wajir', lat: 1.7471, lng: 40.0573 },
  { county: 'Mandera', lat: 3.9366, lng: 41.8670 },
  { county: 'Marsabit', lat: 2.3284, lng: 37.9899 },
  { county: 'Isiolo', lat: 0.3556, lng: 37.5833 },
  { county: 'Meru', lat: 0.0463, lng: 37.6559 },
  { county: 'Tharaka Nithi', lat: -0.2967, lng: 37.7238 },
  { county: 'Embu', lat: -0.5311, lng: 37.4506 },
  { county: 'Kitui', lat: -1.3670, lng: 38.0106 },
  { county: 'Machakos', lat: -1.5177, lng: 37.2634 },
  { county: 'Makueni', lat: -1.8039, lng: 37.6203 },
  { county: 'Nyandarua', lat: -0.1804, lng: 36.5226 },
  { county: 'Nyeri', lat: -0.4197, lng: 36.9476 },
  { county: 'Kirinyaga', lat: -0.6591, lng: 37.3827 },
  { county: 'Muranga', lat: -0.7839, lng: 37.0400 },
  { county: 'Kiambu', lat: -1.1714, lng: 36.8356 },
  { county: 'Turkana', lat: 3.1166, lng: 35.5966 },
  { county: 'West Pokot', lat: 1.2389, lng: 35.1119 },
  { county: 'Samburu', lat: 1.2155, lng: 36.9456 },
  { county: 'Trans Nzoia', lat: 1.0157, lng: 35.0062 },
  { county: 'Uasin Gishu', lat: 0.5143, lng: 35.2698 },
  { county: 'Elgeyo Marakwet', lat: 0.6703, lng: 35.5081 },
  { county: 'Nandi', lat: 0.1836, lng: 35.1269 },
  { county: 'Baringo', lat: 0.4667, lng: 35.9667 },
  { county: 'Laikipia', lat: 0.3606, lng: 36.7819 },
  { county: 'Nakuru', lat: -0.3031, lng: 36.0800 },
  { county: 'Narok', lat: -1.0783, lng: 35.8601 },
  { county: 'Kajiado', lat: -1.8524, lng: 36.7768 },
  { county: 'Kericho', lat: -0.3677, lng: 35.2831 },
  { county: 'Bomet', lat: -0.7813, lng: 35.3416 },
  { county: 'Kakamega', lat: 0.2827, lng: 34.7519 },
  { county: 'Vihiga', lat: 0.0768, lng: 34.7224 },
  { county: 'Bungoma', lat: 0.5635, lng: 34.5606 },
  { county: 'Busia', lat: 0.4608, lng: 34.1115 },
  { county: 'Siaya', lat: 0.0607, lng: 34.2881 },
  { county: 'Kisumu', lat: -0.0917, lng: 34.7680 },
  { county: 'Homa Bay', lat: -0.5273, lng: 34.4571 },
  { county: 'Migori', lat: -1.0634, lng: 34.4731 },
  { county: 'Kisii', lat: -0.6817, lng: 34.7667 },
  { county: 'Nyamira', lat: -0.5633, lng: 34.9358 },
  { county: 'Nairobi', lat: -1.2921, lng: 36.8219 },
];

const TOWN_TO_COUNTY = {
  nairobi: 'Nairobi',
  westlands: 'Nairobi',
  kibera: 'Nairobi',
  kasarani: 'Nairobi',
  embakasi: 'Nairobi',
  mombasa: 'Mombasa',
  nyali: 'Mombasa',
  likoni: 'Mombasa',
  changamwe: 'Mombasa',
  mandera: 'Mandera',
  elwak: 'Mandera',
  takaba: 'Mandera',
  rhamu: 'Mandera',
  banisa: 'Mandera',
  lafey: 'Mandera',
  kisumu: 'Kisumu',
  nakuru: 'Nakuru',
  naivasha: 'Nakuru',
  eldoret: 'Uasin Gishu',
  thika: 'Kiambu',
  ruiru: 'Kiambu',
  kikuyu: 'Kiambu',
  juja: 'Kiambu',
  limuru: 'Kiambu',
  malindi: 'Kilifi',
  kilifi: 'Kilifi',
  garissa: 'Garissa',
  wajir: 'Wajir',
  lodwar: 'Turkana',
  kakamega: 'Kakamega',
  bungoma: 'Bungoma',
  kitale: 'Trans Nzoia',
  nyeri: 'Nyeri',
  meru: 'Meru',
  embu: 'Embu',
  machakos: 'Machakos',
  kisii: 'Kisii',
  kericho: 'Kericho',
  narok: 'Narok',
  kajiado: 'Kajiado',
  kitengela: 'Kajiado',
  ongata: 'Kajiado',
  ngong: 'Kajiado',
  kitui: 'Kitui',
  lamu: 'Lamu',
  voi: 'Taita Taveta',
  nanyuki: 'Laikipia',
  isiolo: 'Isiolo',
  marsabit: 'Marsabit',
  maralal: 'Samburu',
  kapenguria: 'West Pokot',
  kabarnet: 'Baringo',
  bomet: 'Bomet',
  busia: 'Busia',
  siaya: 'Siaya',
  migori: 'Migori',
  homabay: 'Homa Bay',
  'homa bay': 'Homa Bay',
  'murang\'a': 'Muranga',
  muranga: 'Muranga',
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function mapCoordinatesToKenyanCounty(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }
  if (lat < -5.2 || lat > 5.8 || lng < 33.5 || lng > 42.2) {
    return null;
  }
  let nearest = null;
  let minKm = Infinity;
  for (const item of KENYA_COUNTY_CENTROIDS) {
    const d = haversineKm(lat, lng, item.lat, item.lng);
    if (d < minKm) {
      minKm = d;
      nearest = item.county;
    }
  }
  return nearest;
}

export function normalizeCountyName(text) {
  if (!text) return null;
  const clean = String(text)
    .toLowerCase()
    .replace(/county|district|sub-county|municipality|town|city/gi, '')
    .replace(/['’]/g, '')
    .trim();

  if (TOWN_TO_COUNTY[clean]) return TOWN_TO_COUNTY[clean];
  for (const c of KENYA_COUNTY_CENTROIDS) {
    const lc = c.county.toLowerCase();
    if (clean === lc || clean.includes(lc)) return c.county;
  }
  for (const [town, county] of Object.entries(TOWN_TO_COUNTY)) {
    if (clean.includes(town)) return county;
  }
  return null;
}

/**
 * Reverse geocode exact lat/lng via OpenStreetMap Nominatim for accurate
 * town, sub-county, and county resolution. Falls back to centroid mapping.
 */
export async function reverseGeocodeCoordinates(lat, lng) {
  const centroidCounty = mapCoordinatesToKenyanCounty(lat, lng);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=10&addressdetails=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const data = await res.json();
    const addr = data.address || {};
    const rawCounty = addr.county || addr.state || addr.region || addr.city || '';
    const town = addr.town || addr.city || addr.village || addr.suburb || addr.county || null;
    const resolvedCounty =
      normalizeCountyName(rawCounty) ||
      normalizeCountyName(town) ||
      centroidCounty;

    return {
      county: resolvedCounty,
      town,
      countryCode: (addr.country_code || '').toUpperCase() || null,
      displayName: data.display_name || null,
    };
  } catch {
    return {
      county: centroidCounty,
      town: null,
      countryCode: centroidCounty ? 'KE' : null,
      displayName: null,
    };
  }
}

/**
 * Fetch IP geolocation via server function first, then client fallback APIs.
 */
export async function detectIpLocation() {
  for (const url of ['/.netlify/functions/verify-location', '/api/verify-location']) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data && data.available) {
          return {
            ...data,
            detectedCounty:
              normalizeCountyName(data.ipCity) ||
              normalizeCountyName(data.ipRegion) ||
              mapCoordinatesToKenyanCounty(data.latitude, data.longitude),
          };
        }
      }
    } catch {
      // Try next
    }
  }

  for (const fallbackUrl of ['https://ipwho.is/', 'https://ipapi.co/json/']) {
    try {
      const res = await fetch(fallbackUrl);
      if (!res.ok) continue;
      const d = await res.json();
      if (d.success === false || d.error) continue;
      const ipCity = d.city || null;
      const ipRegion = d.region || d.region_name || null;
      const ipCountry = d.country || d.country_name || null;
      const ipCountryCode = d.country_code || d.country_code_iso3 || null;
      const latitude = d.latitude ?? null;
      const longitude = d.longitude ?? null;
      return {
        available: true,
        source: 'client_ip',
        ipCity,
        ipRegion,
        ipCountry,
        ipCountryCode,
        latitude,
        longitude,
        detectedCounty:
          normalizeCountyName(ipCity) ||
          normalizeCountyName(ipRegion) ||
          mapCoordinatesToKenyanCounty(latitude, longitude),
      };
    } catch {
      // Try next fallback
    }
  }

  return { available: false, source: 'unavailable', detectedCounty: null };
}

/**
 * Request high-accuracy browser GPS geolocation + reverse geocode exact county/town.
 */
export function requestGpsLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      return resolve({ available: false, reason: 'Geolocation not supported by this browser.' });
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const geo = await reverseGeocodeCoordinates(latitude, longitude);
        resolve({
          available: true,
          source: 'browser_gps',
          latitude: Number(latitude.toFixed(5)),
          longitude: Number(longitude.toFixed(5)),
          accuracyMeters: Math.round(accuracy || 0),
          gpsCounty: geo.county,
          gpsTown: geo.town,
          countryCode: geo.countryCode,
          displayName: geo.displayName,
        });
      },
      (err) => {
        resolve({
          available: false,
          reason: err.message || 'Location permission was denied.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}

/**
 * Evaluate voter location trust signal comparing:
 *  - selectedCounty (where voter is registering to vote, e.g. Mandera)
 *  - idProvenance (from ID card back/front OCR, e.g. Mombasa)
 *  - ipLocation / gpsLocation (current physical presence)
 */
export function evaluateLocationConfirmation({ selectedCounty, idProvenance, ipLocation, gpsLocation }) {
  const idAreaRaw =
    idProvenance?.county ||
    idProvenance?.homeDistrict ||
    idProvenance?.districtOfBirth ||
    idProvenance?.placeOfIssue ||
    null;
  const idProvenanceCounty = normalizeCountyName(idAreaRaw) || idAreaRaw;

  const isOutOfCounty = Boolean(
    selectedCounty &&
      idProvenanceCounty &&
      normalizeCountyName(selectedCounty) !== normalizeCountyName(idProvenanceCounty)
  );

  // Prefer high-accuracy GPS over ISP IP (ISP IPs in Kenya often route via Nairobi)
  const activeCounty = gpsLocation?.gpsCounty || ipLocation?.detectedCounty || null;
  const normalizedSelected = normalizeCountyName(selectedCounty) || selectedCounty;
  const matchesSelectedCounty = Boolean(
    activeCounty && normalizedSelected && activeCounty.toLowerCase() === normalizedSelected.toLowerCase()
  );

  const inKenya =
    Boolean(gpsLocation?.gpsCounty || gpsLocation?.countryCode === 'KE') ||
    ipLocation?.ipCountryCode === 'KE' ||
    String(ipLocation?.ipCountry || '').toLowerCase() === 'kenya';

  let status = 'pending';
  let summary = 'Confirming current location…';
  let flaggedForReview = false;
  let flagReason = null;
  let eligibilityStatus = isOutOfCounty ? 'verified_out_of_county' : 'verified_local';

  if (gpsLocation?.available && matchesSelectedCounty) {
    status = 'gps_confirmed';
    const placeLabel = gpsLocation.gpsTown && gpsLocation.gpsTown !== normalizedSelected
      ? `${gpsLocation.gpsTown}, ${normalizedSelected}`
      : normalizedSelected;
    summary = isOutOfCounty
      ? `Exact GPS confirmed you are in ${placeLabel} (ID issued in ${idProvenanceCounty}). Out-of-county voting eligibility verified.`
      : `Exact GPS location confirmed in ${placeLabel}.`;
  } else if (gpsLocation?.available && gpsLocation?.gpsCounty && !matchesSelectedCounty) {
    status = 'gps_mismatch';
    flaggedForReview = true;
    flagReason = 'gps_mismatch';
    eligibilityStatus = 'flagged_review';
    summary = `Auto-Flagged: Device GPS detects ${gpsLocation.gpsTown ? `${gpsLocation.gpsTown}, ` : ''}${gpsLocation.gpsCounty}, which differs from your selected voting county (${normalizedSelected}). Flagged for IEBC officer review.`;
  } else if (ipLocation?.available && matchesSelectedCounty) {
    status = 'ip_confirmed';
    summary = isOutOfCounty
      ? `IP location confirmed in ${normalizedSelected} (ID issued in ${idProvenanceCounty}). Out-of-county voting eligibility verified.`
      : `Current location confirmed in ${normalizedSelected} via IP (${ipLocation.ipCity || ipLocation.ipRegion}).`;
  } else if (inKenya && ipLocation?.available) {
    status = 'kenya_ip_routed';
    if (isOutOfCounty) {
      flaggedForReview = true;
      flagReason = 'out_of_county_unconfirmed_gps';
      eligibilityStatus = 'flagged_review';
    }
    summary = `Your network IP routes through ${ipLocation.ipCity || ipLocation.ipRegion || 'Nairobi'} (normal for Kenyan mobile/ISP networks).${
      isOutOfCounty ? ` Auto-Flagged: Your ID shows ${idProvenanceCounty} while you selected ${normalizedSelected}.` : ''
    } Allow GPS location access to confirm exact presence in ${normalizedSelected}.`;
  } else if (ipLocation?.available && !inKenya) {
    status = 'outside_kenya';
    flaggedForReview = true;
    flagReason = 'outside_kenya';
    eligibilityStatus = 'flagged_review';
    summary = `Auto-Flagged: IP detected outside Kenya (${ipLocation.ipCountry || 'Unknown'}). Allow GPS or proceed for IEBC officer review.`;
  } else {
    status = 'unavailable';
    if (isOutOfCounty) {
      flaggedForReview = true;
      flagReason = 'out_of_county_unconfirmed_gps';
      eligibilityStatus = 'flagged_review';
    }
    summary = 'Could not auto-detect IP location. Click "Verify Exact GPS Location" to confirm your county.';
  }

  return {
    status,
    flaggedForReview,
    flagReason,
    eligibilityStatus,
    matchesSelectedCounty,
    isOutOfCounty,
    selectedCounty: normalizedSelected,
    idProvenanceCounty,
    detectedCounty: activeCounty,
    detectedTown: gpsLocation?.gpsTown || ipLocation?.ipCity || null,
    ipCity: ipLocation?.ipCity || null,
    ipRegion: ipLocation?.ipRegion || null,
    ipCountry: ipLocation?.ipCountry || null,
    gpsCounty: gpsLocation?.gpsCounty || null,
    gpsTown: gpsLocation?.gpsTown || null,
    gpsAccuracyMeters: gpsLocation?.accuracyMeters ?? null,
    gpsVerified: Boolean(gpsLocation?.available && gpsLocation?.gpsCounty),
    summary,
  };
}

const locationVerificationService = {
  detectIpLocation,
  requestGpsLocation,
  reverseGeocodeCoordinates,
  evaluateLocationConfirmation,
  mapCoordinatesToKenyanCounty,
  normalizeCountyName,
};

export default locationVerificationService;
