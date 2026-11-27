/**
 * Identity Verification Client Service
 *
 * The browser NEVER sees Smile ID credentials and NEVER decides whether a
 * voter is verified. The flow is:
 *
 *   SPA  ── commitment+salt ──▶  /api/smile-verify  ──▶ Smile ID token minted
 *                                       │
 *                                       └─▶ Firestore: identityVerifications/{commitment}
 *                                                (pending record, allowlisted fields only)
 *   Smile ID webhook ──▶ /api/smile-callback ──▶ Firestore: disposition write
 *
 * The client's only jobs: compute the salted commitment, start the session,
 * then LISTEN to the Firestore record for the authoritative disposition. The
 * authoritative result never comes from the browser.
 *
 * Deliberately removed from this file (both were real security bugs found in
 * audit):
 *   - client-side auto-approve fallback (`runSecureClientVerification`) —
 *     a browser can't verify anything, and this path forged "VERIFIED"
 *     results from OCR alone;
 *   - the `localStorage` verification cache that gates then trusted —
 *     seeding one localStorage key skipped identity checks entirely.
 */

import { db } from '../firebase';
import { doc, onSnapshot, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { createCommitment } from './identityVerificationService';

/* ------------------------------------------------------------------ */
/* Session start                                                      */
/* ------------------------------------------------------------------ */

/**
 * Compute the salted commitment and start a verification session.
 *
 * The National ID number and voter secret are used ONLY here, in memory, to
 * derive the commitment. They are never sent over the network and never
 * persisted.
 *
 * The session starter is called at BOTH candidate paths — `/.netlify/functions/`
 * (the canonical Netlify function route, works without any redirect config)
 * and `/api/` (the friendly alias) — because a site's redirect rules depend on
 * dashboard build settings we don't control. Whichever answers first wins.
 *
 * @returns {Promise<Object>} {
 *   sandbox: boolean,
 *   smileJobId: string,
 *   partnerId?, signature?, timestamp?, sdkConfig?   // present only in live mode
 *   message: string
 * }
 */
export const startIdentityVerification = async ({
  electionId,
  nationalId,
  voterSecret,
  idType = 'KE_NATIONAL_ID',
}) => {
  if (!electionId) throw new Error('electionId is required');
  if (!nationalId) throw new Error('nationalId is required to derive the commitment');
  if (!voterSecret) throw new Error('voterSecret is required to derive the commitment');

  // Salted commitment: keccak256(nationalId | voterSecret | electionId | salt)
  const { commitment, salt } = createCommitment({ nationalId, voterSecret, electionId });

  const payload = JSON.stringify({ commitment, salt, electionId, idType });
  const candidates = ['/.netlify/functions/smile-verify', '/api/smile-verify'];

  let data = null;
  let lastError = null;
  for (const path of candidates) {
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        lastError = new Error(
          errorData.error || 'Verification session failed (HTTP ' + response.status + ')'
        );
        continue;
      }
      data = await response.json();
      break;
    } catch (err) {
      // Network-level failure (DNS, 404 page HTML, CORS) — try the next path.
      lastError = err;
    }
  }
  if (!data) {
    throw lastError || new Error('Identity verification session could not be started. Please try again.');
  }
  if (data.sandbox) {
    return {
      sandbox: true,
      commitment,
      smileJobId: data.smileJobId,
      message: data.message || 'Sandbox mode — no identity check is performed.',
    };
  }

  return {
    sandbox: false,
    commitment,
    smileJobId: data.smileJobId,
    partnerId: data.partnerId,
    signature: data.signature,
    timestamp: data.timestamp,
    sdkConfig: data.sdkConfig,
    message: data.message,
  };
};

/* ------------------------------------------------------------------ */
/* Status listeners (the authoritative source)                        */
/* ------------------------------------------------------------------ */

/**
 * Subscribe to the authoritative verification disposition for a commitment.
 * The record holds ONLY: commitment, salt, electionId, idType, provider,
 * smileJobId, verificationStatus, verificationReason, reviewState...
 * so subscribing client-side is safe by construction.
 *
 * @returns {Function} unsubscribe
 */
export const subscribeVerificationStatus = (commitment, onChange) => {
  if (!commitment || !onChange) return () => {};

  return onSnapshot(
    doc(db, 'identityVerifications', commitment),
    (snap) => {
      if (!snap.exists) {
        onChange({ verificationStatus: 'pending', verificationReason: null, reviewState: 'pending' });
        return;
      }
      const d = snap.data();
      onChange({
        verificationStatus: d.verificationStatus,
        verificationReason: d.verificationReason,
        reviewState: d.reviewState,
        verifiedAt: d.verifiedAt || null,
      });
    },
    (err) => {
      console.warn('[IdentityVerification] status listener error:', err.message);
      onChange({ verificationStatus: 'error', verificationReason: err.message, reviewState: 'manual_review' });
    }
  );
};

/** One-shot read of the same record. */
export const getVerificationStatus = async (commitment) => {
  if (!commitment) return { verificationStatus: 'pending', verificationReason: null, reviewState: 'pending' };
  try {
    const snap = await getDoc(doc(db, 'identityVerifications', commitment));
    if (!snap.exists) return { verificationStatus: 'pending', verificationReason: null, reviewState: 'pending' };
    const d = snap.data();
    return {
      verificationStatus: d.verificationStatus,
      verificationReason: d.verificationReason,
      reviewState: d.reviewState,
      verifiedAt: d.verifiedAt || null,
    };
  } catch (err) {
    console.warn('[IdentityVerification] status read failed:', err.message);
    return { verificationStatus: 'error', verificationReason: err.message, reviewState: 'manual_review' };
  }
};

/* ------------------------------------------------------------------ */
/* Legacy voter-registration status (admin/review views)              */
/* ------------------------------------------------------------------ */

/**
 * Legacy read of the older registration-request pipeline. Used by the admin
 * review views and the VotePage advisory log — NOT as a verification verdict
 * and with NO localStorage fallback.
 */
export const checkSmileVerificationStatus = async (walletAddress) => {
  if (!walletAddress) {
    return { verified: false, status: 'NO_WALLET', message: 'No wallet connected' };
  }

  try {
    const reqRef = collection(db, 'voterRegistrationRequests');
    const q = query(reqRef, where('walletAddress', '==', walletAddress));
    const snap2 = await getDocs(q);

    if (!snap2.empty) {
      const regData = snap2.docs[0].data();
      const smileStatus = regData.smileStatus;
      const isVerified = smileStatus === 'smile_verified' || smileStatus === 'verified' || regData.status === 'approved';
      return {
        verified: isVerified,
        status: smileStatus || (regData.status === 'approved' ? 'VERIFIED' : 'PENDING'),
        jobId: regData.smileJobId || null,
      };
    }
  } catch (firestoreErr) {
    console.warn('[SmileIdService] legacy status read failed:', firestoreErr.message);
  }

  return {
    verified: false,
    status: 'UNVERIFIED',
    message: 'Identity has not been verified in the legacy pipeline',
  };
};

/* ------------------------------------------------------------------ */
/* Compatibility wrapper for the registration submit path             */
/* ------------------------------------------------------------------ */

/**
 * Backwards-compatible wrapper used by RegistrationPage's submit handler.
 * Starts a real verification session and returns an HONEST result — it never
 * fabricates success. In sandbox mode the result is `PENDING_REVIEW`, not
 * `VERIFIED`.
 *
 * @returns {Promise<Object>} { success, status, smileJobId?, commitment?, salt?, sandbox?, message }
 */
export const verifyVoterIdentity = async ({
  electionId = '1',
  nationalId,
  voterSecret,
  idType = 'KE_NATIONAL_ID',
  existingSession = null,
}) => {
  try {
    if (existingSession && existingSession.smileJobId) {
      // Reuse the session already started by the guided verification flow.
      return existingSession.sandbox
        ? { success: true, status: 'PENDING_REVIEW', smileJobId: existingSession.smileJobId, sandbox: true, message: 'Sandbox mode — no identity check is performed.' }
        : { success: true, status: 'VERIFICATION_STARTED', smileJobId: existingSession.smileJobId, sandbox: false, message: 'Verification session already started — complete the document and liveness check.' };
    }
    const session = await startIdentityVerification({ electionId, nationalId, voterSecret, idType });

    if (session.sandbox) {
      return {
        success: true,
        status: 'PENDING_REVIEW',
        smileJobId: session.smileJobId,
        sandbox: true,
        message: session.message,
      };
    }

    return {
      success: true,
      status: 'VERIFICATION_STARTED',
      smileJobId: session.smileJobId,
      sandbox: false,
      message: session.message || 'Verification session started — complete the document and liveness check.',
    };
  } catch (err) {
    return {
      success: false,
      status: 'ERROR',
      message: err.message || 'Identity verification service unavailable. Please try again.',
    };
  }
};

export default {
  startIdentityVerification,
  subscribeVerificationStatus,
  getVerificationStatus,
  checkSmileVerificationStatus,
  verifyVoterIdentity,
};