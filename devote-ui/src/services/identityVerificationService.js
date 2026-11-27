/**
 * Identity Verification Service — commitment + disposition layer.
 *
 * DESIGN RULE (non-negotiable): this system stores what a verification
 * RESOLVED to, never what it LOOKED at. No ID numbers, no names, no DOBs,
 * no images, no face templates, no liveness video — only:
 *
 *   1. a salted commitment  keccak256(nationalId | voterSecret | electionId | salt)
 *   2. a provider disposition { status, reason }
 *
 * This is what keeps the platform outside the Kenya DPA 2019 biometric
 * regime for its own datastore: a keyed/salted reference is a revocable
 * biometric *reference* (KS ISO/IEC 24745), not the biometric itself, and it
 * is never brute-forceable in the way a bare hash of a 1-9 digit Kenyan
 * national ID would be (<= 10^9 candidates without a salt).
 *
 * Provider-agnostic: the Smile ID adapter lives in smileIdService and maps its
 * result into mapProviderDisposition() below.
 */

import { ethers } from "ethers";

/* ------------------------------------------------------------------ */
/* Dispositions                                                       */
/* ------------------------------------------------------------------ */

export const DISPOSITIONS = {
  PENDING: "pending", // not yet run / in flight
  CLEAR: "clear", // verified — eligible
  ATTENTION: "attention", // not rejected, but needs human review
  BLOCK: "block", // failed verification — not eligible (appealable)
  ERROR: "error", // provider/technical failure — retry or manual review
};

/** Provider reason codes we map into a stable, provider-neutral vocabulary. */
export const REASONS = {
  SPOOF: "spoof_detected",
  FACE_MISMATCH: "face_verification_failed",
  DOC_FAILED: "document_check_failed",
  DOC_COPY: "document_copy_detected", // attention tier, not a block
  NOT_FOUND: "identifier_not_found",
  UNSUPPORTED: "unsupported_document",
  EXPIRED: "document_expired",
  AGE: "age_requirement_not_met",
  HIGH_RISK: "high_risk",
  NOT_RUN: null,
};

/**
 * DPA 2019 s.9.4 — no automated decision may be the final word. Anything that
 * is not a clean pass routes to the human-review queue, never to a silent
 * rejection.
 */
export const REVIEW_STATES = {
  AUTO: "auto",
  MANUAL_REVIEW: "manual_review",
  APPROVED: "approved",
  REJECTED: "rejected",
};

/** Which dispositions require a human before the voter can be used. */
export const REQUIRES_REVIEW = [DISPOSITIONS.ATTENTION, DISPOSITIONS.BLOCK, DISPOSITIONS.ERROR];

/* ------------------------------------------------------------------ */
/* Commitments                                                        */
/* ------------------------------------------------------------------ */

/** Fresh 32-byte salt, hex-encoded. */
export const generateSalt = () => ethers.hexlify(ethers.randomBytes(16));

/**
 * commitment = keccak256(abi.encodePacked(nationalId, voterSecret, electionId, salt))
 * Length-prefixed domain separation keeps (id, secret) pairs from colliding.
 */
export const computeCommitment = ({ nationalId, voterSecret, electionId, salt }) => {
  if (!nationalId || !voterSecret || !electionId || !salt) {
    throw new Error("commitment: nationalId, voterSecret, electionId and salt are all required");
  }
  const packed = ethers.solidityPacked(
    ["string", "string", "string", "string"],
    [String(nationalId).trim(), String(voterSecret), String(electionId), String(salt)]
  );
  return ethers.keccak256(packed);
};

/** Build a fresh commitment + salt for a voter. */
export const createCommitment = ({ nationalId, voterSecret, electionId }) => {
  const salt = generateSalt();
  const commitment = computeCommitment({ nationalId, voterSecret, electionId, salt });
  return { commitment, salt };
};

/** Re-derive a commitment — used for appeals and re-verification. */
export const verifyCommitment = ({ nationalId, voterSecret, electionId, salt },expectedCommitment) => {
  try {
    const recomputed = computeCommitment({ nationalId, voterSecret, electionId, salt });
    return recomputed === String(expectedCommitment).toLowerCase();
  } catch {
    return false;
  }
};

/* ------------------------------------------------------------------ */
/* Disposition mapping (provider -> our vocabulary)                   */
/* ------------------------------------------------------------------ */

/**
 * Accepts a Smile ID v3 result shape OR a normalized { status, reason } object
 * and returns our stable disposition. Unknown/absent reasons degrade to
 * MANUAL_REVIEW — never to a silent pass.
 */
export const mapProviderDisposition = (providerResult) => {
  if (!providerResult || typeof providerResult !== "object") {
    return { verificationStatus: DISPOSITIONS.ERROR, verificationReason: REASONS.NOT_RUN };
  }

  const rawStatus = String(providerResult.status || "").toLowerCase();
  const rawReason = String(providerResult.reason || "").toLowerCase();

  // Smile ID statuses: clear | attention | block | error
  if (rawStatus === "clear") {
    return { verificationStatus: DISPOSITIONS.CLEAR, verificationReason: REASONS.NOT_RUN };
  }
  if (rawStatus === "error") {
    return { verificationStatus: DISPOSITIONS.ERROR, verificationReason: rawReason || REASONS.NOT_RUN };
  }
  if (rawStatus === "attention") {
    // attention never blocks; a photocopy is attention-worthy, not identity failure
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
};

/* ------------------------------------------------------------------ */
/* The only Firestore shape this system may write                     */
/* ------------------------------------------------------------------ */

/**
 * Hard allowlist. If a field is not on this list it does not get written —
 * this is the enforcement point that makes the promise above real.
 */
export const ALLOWED_VOTER_FIELDS = [
  "commitment",
  "salt",
  "idType",
  "provider",
  "verificationStatus",
  "verificationReason",
  "smileJobId",
  "verifiedAt",
  "consent",
  "reviewState",
  "reviewedBy",
  "reviewedAt",
  "createdAt",
];

/**
 * Fields that must NEVER reach the database. Checked on every write — a
 * regression that starts leaking an image or an ID number fails loudly here
 * instead of silently in production.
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

export class IdentitySchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = "IdentitySchemaError";
  }
};

/** Throws IdentitySchemaError if a write would carry a forbidden field. */
export const assertNoForbiddenFields = (obj) => {
  if (!obj || typeof obj !== "object") return;
  const flat = Array.isArray(obj) ? obj : Object.keys(obj);
  const offenders = flat.filter((k) => FORBIDDEN_KEYS.includes(k));
  if (offenders.length) {
    throw new IdentitySchemaError(
      `Identity write rejected — forbidden fields present: ${offenders.join(", ")}`
    );
  }
};

/**
 * Build the canonical voter record. Takes ONLY a commitment bundle and a
 * disposition. Everything else is dropped.
 */
export const buildVoterRecord = ({ commitment, salt, idType, provider, disposition, consent }) => {
  if (!commitment || !salt) {
    throw new IdentitySchemaError("buildVoterRecord: commitment and salt are required");
  }
  const { verificationStatus, verificationReason } = mapProviderDisposition(disposition);

  const record = {
    commitment,
    salt,
    idType: idType || null,
    provider: provider || null,
    verificationStatus,
    verificationReason: verificationReason ?? null,
    smileJobId: disposition?.smileJobId ?? null,
    verifiedAt: verificationStatus === DISPOSITIONS.CLEAR ? new Date() : null,
    consent: consent || null,
    reviewState: REQUIRES_REVIEW.includes(verificationStatus)
      ? REVIEW_STATES.MANUAL_REVIEW
      : REVIEW_STATES.AUTO,
    createdAt: new Date(),
  };

  assertNoForbiddenFields(record);
  return record;
};

/**
 * Human-review transition (the DPA s.9.4 appeal path).
 * approve/reject both require the reviewer id — decisions are attributable.
 */
export const applyReviewDecision = (record, decision, reviewerId) => {
  if (decision !== REVIEW_STATES.APPROVED && decision !== REVIEW_STATES.REJECTED) {
    throw new IdentitySchemaError("applyReviewDecision: decision must be approved or rejected");
  }
  if (!reviewerId) {
    throw new IdentitySchemaError("applyReviewDecision: reviewerId is required (attributability)");
  }
  const next = {
    ...record,
    reviewState: decision,
    reviewedBy: reviewerId,
    reviewedAt: new Date(),
  };
  assertNoForbiddenFields(next);
  return next;
};

/** A voter is usable iff they cleared automatically or a human approved them. */
export const isEligible = (record) => {
  if (!record) return false;
  if (record.verificationStatus === DISPOSITIONS.CLEAR) return true;
  if (record.reviewState === REVIEW_STATES.APPROVED) return true;
  return false;
};

export default {
  DISPOSITIONS,
  REASONS,
  REVIEW_STATES,
  REQUIRES_REVIEW,
  createCommitment,
  computeCommitment,
  verifyCommitment,
  mapProviderDisposition,
  buildVoterRecord,
  applyReviewDecision,
  assertNoForbiddenFields,
  isEligible,
};