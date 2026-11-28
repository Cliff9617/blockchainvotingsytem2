/**
 * Netlify Serverless Function: verify-location
 * GET /.netlify/functions/verify-location (proxied as GET /api/verify-location)
 *
 * Resolves the voter's approximate IP geolocation server-side (no CORS/ad-block issues)
 * to support out-of-county voter verification (e.g., ID issued in Mombasa, voter
 * currently residing and voting in Mandera).
 */

'use strict';

function getClientIp(headers = {}) {
  const nf = headers['x-nf-client-connection-ip'] || headers['X-Nf-Client-Connection-Ip'];
  if (nf) return nf.trim();
  const fwd = headers['x-forwarded-for'] || headers['X-Forwarded-For'];
  if (fwd) return fwd.split(',')[0].trim();
  return headers['client-ip'] || '';
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }

  const clientIp = getClientIp(event.headers);
  const isLocal = !clientIp || clientIp === '127.0.0.1' || clientIp === '::1' || clientIp.startsWith('192.168.') || clientIp.startsWith('10.');

  const target = isLocal ? 'https://ipwho.is/' : `https://ipwho.is/${encodeURIComponent(clientIp)}`;

  try {
    const res = await fetch(target);
    if (!res.ok) throw new Error(`IP lookup HTTP ${res.status}`);
    const data = await res.json();

    if (data && data.success !== false) {
      return json(200, {
        available: true,
        source: 'server_ip',
        ipCity: data.city || null,
        ipRegion: data.region || null,
        ipCountry: data.country || null,
        ipCountryCode: data.country_code || null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        isp: data.connection?.isp || null,
      });
    }
  } catch (err) {
    console.warn('[verify-location] ipwho.is failed:', err.message);
  }

  return json(200, {
    available: false,
    source: 'server_ip',
    message: 'Server IP geolocation unavailable; client fallback will be used.',
  });
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    },
    body: JSON.stringify(body),
  };
}
