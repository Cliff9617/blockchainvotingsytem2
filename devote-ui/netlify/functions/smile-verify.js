/**
 * Netlify Serverless Function: smile-verify
 * POST /.netlify/functions/smile-verify (proxied as POST /api/smile-verify)
 *
 * Identity Verification SESSION STARTER.
 *
 * The browser NEVER sees Smile ID credentials. The SPA computes a salted
 * commitment to the voter's National ID + secret + election (see
 * src/services/identityVerificationService.js) and sends ONLY that
 * commitment here. This function:
 *
 *   1. writes a PENDING verification record (commitment + salt + electionId,
 *      nothing else — see lib/identityDisposition.cjs) to Firestore,
 *   2. mints a short-lived Smile ID partner signature server-side,
 *   3. returns the signature + timestamp + jobId so the SPA can boot the
 *      Smile ID v12 Web SDK (Enhanced Document Verification:
 *      document authenticity + face compare + active liveness "turn right,
 *      then left" + issuer/registry cross-check).
 *
 * The authoritative verdict arrives asynchronously on /smile-callback and is
 * the ONLY thing written back. The browser result is never a verdict.
 *
 * If Smile ID credentials are not configured the function returns
 * { sandbox: true } so the UI can show an honest "sandbox simulation"
 * state. It NEVER fabricates a verified result.
 */

'use strict';

const crypto = require('crypto');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { buildPendingRecord, IdentitySchemaError } = require('./lib/identityDisposition.cjs');

// ── Firebase Admin initialisation (lazy singleton) ─────────────────────────
function getDb() {
  if (!getApps().length) {
    const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_B64
      ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_KEY_B64, 'base64').toString('utf8')
      : process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    if (!rawKey) {
      console.warn('[smile-verify] FIREBASE_SERVICE_ACCOUNT_KEY not set — verification records will not persist');
      return null;
    }
    try {
      initializeApp({ credential: cert(JSON.parse(rawKey)) });
    } catch (err) {
      console.error('[smile-verify] service account key parse failed:', err.message);
      return null;
    }
  }
  return getFirestore();
}

function buildSecKey(partnerId, apiKey) {
  const timestamp = new Date().toISOString();
  const toSign = `${partnerId}:${timestamp}`;
  const signature = crypto.createHmac('sha256', apiKey).update(toSign).digest('base64');
  return `${signature}|${timestamp}`;
}

function newJobId() {
  return `job-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'Invalid JSON body' });
  }

  const { commitment, salt, electionId, idType } = body;

  // ── Validate the commitment shape ───────────────────────────────────────────
  if (!commitment || !salt || !electionId) {
    return json(400, { error: 'commitment, salt and electionId are required' });
  }

  // Build the pending record through the allowlist guard. Any PII-shaped
  // field in the request is ignored; only the allowlisted fields exist.
  let record;
  try {
    record = buildPendingRecord({
      commitment,
      salt,
      electionId,
      idType,
      provider: 'smileid_enhanced_document_verification',
    });
  } catch (err) {
    if (err instanceof IdentitySchemaError) {
      return json(400, { error: err.message });
    }
    console.error('[smile-verify] record build failed:', err);
    return json(500, { error: 'Could not start verification session' });
  }

  const db = getDb();
  const jobId = newJobId();

  // ── Persist the pending verification record (commitments only) ─────────────
  if (db) {
    try {
      await db.collection('identityVerifications').doc(record.commitment).set(
        { ...record, smileJobId: jobId },
        { merge: true }
      );
    } catch (err) {
      console.error('[smile-verify] Firestore write failed:', err.message);
      return json(502, { error: 'Verification session could not be created. Please try again.' });
    }
  }

  // ── Mint the Smile ID partner signature server-side ────────────────────────
  const partnerId = process.env.SMILE_PARTNER_ID || process.env.SMILE_PARTNER;
  const apiKey = process.env.SMILE_API_KEY;
  const env = (process.env.SMILE_ENVIRONMENT || 'sandbox').toLowerCase();

  if (!partnerId || !apiKey || partnerId === 'placeholder_partner_id') {
    // Honest sandbox: the SPA shows "sandbox simulation" and the record stays
    // pending for human review. No fabricated verification, ever.
    console.log('[smile-verify] Sandbox mode: no Smile ID credentials configured');
    return json(200, {
      sandbox: true,
      smileJobId: jobId,
      message: 'Identity verification is running in sandbox mode. No identity check is performed.',
    });
  }

  try {
    const [signature, timestamp] = buildSecKey(partnerId, apiKey).split('|');
    return json(200, {
      sandbox: false,
      smileJobId: jobId,
      partnerId,
      signature,
      timestamp,
      environment: env === 'production' ? 'production' : 'sandbox',
      sdkConfig: {
        product: 'enhanced_document_verification',
        useStrictMode: true,           // Enhanced SmartSelfie active liveness (turn right, then left)
        documentCaptureModes: ['camera'],
        idSelection: { KE: ['IDENTITY_CARD'] },
        consentRegion: 'eu',           // stricter consent default — the honest choice
      },
    });
  } catch (err) {
    console.error('[smile-verify] signature mint failed:', err.message);
    return json(502, { error: 'Identity verification service unavailable. Please try again.' });
  }
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
    body: JSON.stringify(body),
  };
}