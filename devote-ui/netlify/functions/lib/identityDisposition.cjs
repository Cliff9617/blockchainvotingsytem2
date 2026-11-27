/**
 * Shared identity-disposition logic for the Netlify functions (CommonJS port
 * of src/services/identityVerificationService.js, which is ESM for the SPA).
 *
 * DESIGN RULE: the backend stores what a verification RESOLVED to, never what
 * it LOOKED at. A Smile ID v3 webhook payload carries `id_fields` and
 * `image_links` (URLs to the submitted selfie and document images, present
 * even on blocks). Nothing from that list is ever copied into Firestore.
 *
 * This module is intentionally dependency-free so it can be unit-tested
 * directly with plain `node`.
 */

"use strict";

const DISPOSITIONS = {
  PENDING: "pending",
  CLEAR: "clear",
  ATTENTION: "attention",
  BLOCK: "block",
  ERROR: "error",
};

const REASONS = {
  SPOOF: "spoof_detected",
  FACE_MISMATCH: "face_verification_failed",
  DOC_FAILED: "document_check_failed",
  DOC_COPY: "document_copy_detected",
  NOT_FOUND: "identifier_not_found",
  UNSUPPORTED: "unsupported_document",
  EXPIRED: "document_expired",
  AGE: "age_requirement_not_met",
  HIGH_RISK: "high_risk",
  NOT_RUN: null,
};

/**
 * DPA 2019 s.9.4 — right not to be subject to a purely automated outcome.
 * Anything that is not a clean pass routes to the human-review queue, never
 * to a silent rejection.
 */
const REVIEW_STATES = {
  AUTO: "auto",
  MANUAL_REVIEW: "manual_review",
  APPROVED: "approved",
  REJECTED: "rejected",
  PENDING: "pending",
};

const REQUIRES_REVIEW = [DISPOSITIONS.ATTENTION, DISPOSITIONS.BLOCK, DISPOSITIONS.ERROR];

/** Fields a verification record may contain. Nothing else is written. */
const ALLOWED_FIELDS = [
  "commitment",
  "salt",
  "electionId",
  "idType",
  "provider",
  "smileJobId",
  "verificationStatus",
  "verificationReason",
  "verifiedAt",
  "consent",
  "reviewState",
  "reviewedBy",
  "reviewedAt",
  "createdAt",
  "updatedAt",
];

/**
 * Fields that must NEVER be persisted. Checked on every disposition write —
 * if a future change starts copying a provider field through, the write fails
 * loudly here instead of silently in production.
 */
const FORBIDDEN_KEYS = [
  "idNumber",
  "nationalId",
  "id_fields",
  "image_links",
  "photo_url",
  "photoUrl",
  "document_link",
  "kyc_receipt",
  "selfieBase64",
  "idFrontBase64",
  "idBackBase64",
  "selfie",
  "idFront",
  "idBack",
  "referenceImage",
  "auditImages",
  "faceEmbedding",
  "faceTemplate",
  "livenessVideo",
  "fullName",
  "dob",
  "dateOfBirth",
  "phoneNumber",
  "phone",
  "address",
  "pin",
];

class IdentitySchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = "IdentitySchemaError";
  }
}

function assertNoForbiddenFields(obj) {
  if (!obj || typeof obj !== "object") return;
  const keys = Object.keys(obj);
  const offenders = keys.filter((k) => FORBIDDEN_KEYS.includes(k));
  if (offenders.length) {
    throw new IdentitySchemaError(
      "Identity write rejected - forbidden fields present: " + offenders.join(", ")
    );
  }
}

/** Only keep the allowlisted keys from an object (belt and braces). */
function sanitizeRecord(obj) {
  const out = {};
  for (const k of ALLOWED_FIELDS) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
  }
  return out;
}

/**
 * Accepts a Smile ID v3 result shape OR a normalized { status, reason } object
 * and returns our stable disposition. Unknown/absent reasons degrade to
 * manual review or error — never to a silent pass.
 */
function mapProviderDisposition(providerResult) {
  if (!providerResult || typeof providerResult !== "object") {
    return { verificationStatus: DISPOSITIONS.ERROR, verificationReason: REASONS.NOT_RUN };
  }
  const rawStatus = String(providerResult.status || "").toLowerCase();
  const rawReason = String(providerResult.reason || "").toLowerCase();

  if (rawStatus === "clear") {
    return { verificationStatus: DISPOSITIONS.CLEAR, verificationReason: REASONS.NOT_RUN };
  }
  if (rawStatus === "error") {
    return { verificationStatus: DISPOSITIONS.ERROR, verificationReason: rawReason || REASONS.NOT_RUN };
  }
  if (rawStatus === "attention") {
    // attention never blocks — a photocopy is attention-worthy, not identity failure
    return { verificationStatus: DISPOSITIONS.ATTENTION, verificationReason: rawReason || REASONS.HIGH_RISK };
  }
  if (rawStatus === "block") {
    const known = Object.values(REASONS).includes(rawReason);
    return {
      verificationStatus: DISPOSITIONS.BLOCK,
      verificationReason: known ? rawReason : REASONS.HIGH_RISK,
    };
  }
  return { verificationStatus: DISPOSITIONS.ERROR, verificationReason: rawReason || REASONS.NOT_RUN };
}

/** Build the pending record written when a verification session starts. */
function buildPendingRecord({ commitment, salt, electionId, idType, provider, consent }) {
  if (!commitment || !/^0x[0-9a-fA-F]{64}$/.test(String(commitment))) {
    throw new IdentitySchemaError("commitment must be a 0x-prefixed 32-byte hex string");
  }
  if (!salt) throw new IdentitySchemaError("salt is required");
  if (!electionId) throw new IdentitySchemaError("electionId is required");

  const record = {
    commitment: String(commitment),
    salt: String(salt),
    electionId: String(electionId),
    idType: idType || null,
    provider: provider || null,
    verificationStatus: DISPOSITIONS.PENDING,
    verificationReason: REASONS.NOT_RUN,
    reviewState: REVIEW_STATES.PENDING,
    consent: consent || null,
    createdAt: new Date().toISOString(),
  };
  assertNoForbiddenFields(record);
  return sanitizeRecord(record);
}

/**
 * Build the disposition patch written when the webhook lands.
 * `providerResult` is the ONLY provider input used: { status, reason, smileJobId }.
 * The full webhook payload (id_fields, image_links, ...) is deliberately dropped
 * by callers before reaching here.
 */
function buildDispositionPatch({ providerResult, reviewedNow }) {
  const mapped = mapProviderDisposition(providerResult);
  const patch = {
    smileJobId: providerResult && providerResult.smileJobId ? String(providerResult.smileJobId) : null,
    verificationStatus: mapped.verificationStatus,
    verificationReason: mapped.verificationReason,
    reviewState: REQUIRES_REVIEW.includes(mapped.verificationStatus)
      ? REVIEW_STATES.MANUAL_REVIEW
      : REVIEW_STATES.AUTO,
    verifiedAt: mapped.verificationStatus === DISPOSITIONS.CLEAR ? new Date().toISOString() : null,
    updatedAt: new Date().toISOString(),
  };
  assertNoForbiddenFields(patch);
  return sanitizeRecord(patch);
}

module.exports = {
  DISPOSITIONS,
  REASONS,
  REVIEW_STATES,
  REQUIRES_REVIEW,
  ALLOWED_FIELDS,
  FORBIDDEN_KEYS,
  IdentitySchemaError,
  assertNoForbiddenFields,
  sanitizeRecord,
  mapProviderDisposition,
  buildPendingRecord,
  buildDispositionPatch,
};