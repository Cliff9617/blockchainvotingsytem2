/**
 * Netlify Serverless Function: smile-callback
 * POST /.netlify/functions/smile-callback (proxied as POST /api/smile-callback)
 *
 * Webhook handler for Smile ID v3 verification results.
 *
 * Two hard rules, learned from a real audit of this codebase:
 *
 *   1. THE SIGNATURE IS MANDATORY. The previous version skipped verification
 *      whenever the API key or the signature headers were absent, which made
 *      the webhook forgeable (a POST with a crafted ResultCode could mark any
 *      wallet verified). Now: no signature, no timestamp, no API key
 *      configured -> the callback is REJECTED. There is no unauthenticated path.
 *
 *   2. ONLY THE DISPOSITION IS STORED. Smile ID's callback payload contains
 *      `id_fields` (full name, DOB, phone) and `image_links` (URLs to the
 *      submitted selfie and document images). Those fields exist in the
 *      payload even on blocks and are read by NOTHING here. The only values
 *      extracted are status, reason and the job id, and the write goes through
 *      the allowlist guard in lib/identityDisposition.cjs — so a field name
 *      that should never be persisted physically cannot be persisted.
 */

'use strict';

const crypto = require('crypto');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { buildDispositionPatch, IdentitySchemaError } = require('./lib/identityDisposition.cjs');

function getDb() {
  if (!getApps().length) {
    const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_B64
      ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_KEY_B64, 'base64').toString('utf8')
      : process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (!rawKey) {
      console.warn('[smile-callback] FIREBASE_SERVICE_ACCOUNT_KEY not set — cannot persist dispositions');
      return null;
    }
    try {
      initializeApp({ credential: cert(JSON.parse(rawKey)) });
    } catch (err) {
      console.error('[smile-callback] service account key parse failed:', err.message);
      return null;
    }
  }
  return getFirestore();
}

/**
 * Extract ONLY the provider-neutral disposition inputs from a v3 (or legacy
 * v2-shaped) callback payload. `id_fields` / `image_links` are never read.
 */
function extractDisposition(payload) {
  const partnerParams = (payload && payload.PartnerParams) || (payload && payload.partner_params) || {};
  const jobId = partnerParams.job_id || (payload && payload.job_id) || null;
  const userId = partnerParams.user_id || (payload && payload.user_id) || null;

  // v3 shape: payload.result = { status, reason, ... } (or top-level status/reason)
  const result = (payload && payload.result) || {};
  const status = result.status || payload.status || null;
  const reason = result.reason || payload.reason || null;

  // Legacy v2 fallback: Actions / ResultCode
  let legacyStatus = null;
  let legacyReason = null;
  const actions = payload.Actions || {};
  const resultCode = String(payload.ResultCode || '');
  if (actions.Return_Personal_Info === 'Verified' || actions.Verify_ID_Number === 'Passed' || resultCode === '0810' || resultCode === '1012') {
    legacyStatus = 'clear';
  } else if (actions.Return_Personal_Info === 'Not Verified' || actions.Verify_ID_Number === 'Failed' || resultCode === '0811') {
    legacyStatus = 'block';
    legacyReason = resultCode === '0811' ? 'face_verification_failed' : 'identifier_not_found';
  }

  return {
    jobId,
    userId,
    providerResult: {
      smileJobId: jobId,
      status: status || legacyStatus || null,
      reason: reason || legacyReason || null,
    },
    // Retained ONLY for the audit trail; never provider body fields.
    resultCode: resultCode || null,
  };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, X-Smile-Signature, X-Smile-Timestamp',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      },
      body: '',
    };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'Invalid JSON payload' });
  }

  const apiKey = process.env.SMILE_API_KEY;
  const signature = event.headers['x-smile-signature'] || event.headers['X-Smile-Signature'] || payload.signature;
  const timestamp = event.headers['x-smile-timestamp'] || event.headers['X-Smile-Timestamp'] || payload.timestamp;

  // ── MANDATORY signature verification ───────────────────────────────────────
  if (!apiKey) {
    console.warn('[smile-callback] SMILE_API_KEY not configured — refusing unverifiable callback');
    return json(503, { error: 'Callback endpoint not configured for verification' });
  }
  if (!signature || !timestamp) {
    console.warn('[smile-callback] Missing signature/timestamp — rejected');
    return json(401, { error: 'Missing callback signature' });
  }
  try {
    const hmac = crypto.createHmac('sha256', apiKey).update(timestamp).digest('base64');
    const ok = crypto.timingSafeEqual(Buffer.from(String(signature)), Buffer.from(hmac));
    if (!ok) {
      console.warn('[smile-callback] Invalid callback signature — rejected');
      return json(401, { error: 'Unauthorized callback signature' });
    }
  } catch (err) {
    console.error('[smile-callback] signature verification error:', err.message);
    return json(401, { error: 'Unauthorized callback signature' });
  }

  const { jobId, providerResult } = extractDisposition(payload);
  if (!jobId) {
    return json(400, { error: 'Missing job_id in callback payload' });
  }

  let patch;
  try {
    patch = buildDispositionPatch({ providerResult });
  } catch (err) {
    if (err instanceof IdentitySchemaError) {
      console.error('[smile-callback] disposition build rejected:', err.message);
      return json(500, { error: 'Disposition rejected by schema guard' });
    }
    console.error('[smile-callback] disposition build failed:', err.message);
    return json(500, { error: 'Disposition processing failed' });
  }

  const db = getDb();
  if (db) {
    try {
      // Find the verification record by the job we minted at session start.
      const snap = await db.collection('identityVerifications')
        .where('smileJobId', '==', jobId)
        .limit(1)
        .get();

      if (snap.empty) {
        console.warn('[smile-callback] no verification record for job', jobId);
        return json(200, { success: true, jobId, status: patch.verificationStatus, orphaned: true });
      }

      await snap.docs[0].ref.update({
        verificationStatus: patch.verificationStatus,
        verificationReason: patch.verificationReason,
        reviewState: patch.reviewState,
        verifiedAt: patch.verifiedAt,
        updatedAt: patch.updatedAt,
      });
    } catch (dbErr) {
      console.error('[smile-callback] Firestore update failed:', dbErr.message);
      // 200 anyway so the provider webhook does not retry-loop on our outage;
      // the record stays pending and the human-review queue covers it.
    }
  }

  return json(200, { success: true, jobId, status: patch.verificationStatus });
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

// Exported for unit tests (Netlify only requires the default handler).
module.exports = { handler: exports.handler, _test: { extractDisposition } };