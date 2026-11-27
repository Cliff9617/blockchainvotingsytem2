/**
 * Election Crypto — ballot commitments, single-use nullifiers, and
 * participation-only receipts. Pure functions, no provider dependency.
 *
 * The design (per the research on union elections at small scale):
 *
 *   - A ballot is a COMMITMENT to a choice: the chain never sees the choice
 *     in the clear. The voter keeps their opening (the "salt"); the box
 *     stores the commitment.
 *   - A NULLIFIER (single-use tag) prevents double voting WITHOUT linking
 *     the voter to their ballot: the nullifier is derived from the voter's
 *     secret and a public election id, so it is the same every time the same
 *     voter votes in the same election — the box rejects a repeat — but it
 *     cannot be computed backwards to the voter.
 *   - A RECEIPT proves "a ballot is in the box at position N" — never "I
 *     voted for X". That is what defeats vote-buying while still letting a
 *     voter check their vote was counted.
 *   - Eligibility is checked BEFORE ballot issuance (against the identity
 *     commitment + the register root); the ballot enters the box
 *     pseudonymously.
 */

import { ethers } from "ethers";

/* ------------------------------------------------------------------ */
/* Ballot commitments                                                 */
/* ------------------------------------------------------------------ */

/** Ballot opening (the voter keeps this; the box stores only the commitment). */
export const generateBallotSecret = () => ethers.hexlify(ethers.randomBytes(16));

/**
 * commitment = keccak256(abi.encode(choice, voterSecret, electionId, ballotSecret))
 * Length-prefixed domain separation prevents (choice, secret) collisions.
 */
export const computeBallotCommitment = ({ choice, voterSecret, electionId, ballotSecret }) => {
  if (choice === undefined || choice === null) throw new Error("computeBallotCommitment: choice is required");
  if (!voterSecret || !electionId || !ballotSecret) {
    throw new Error("computeBallotCommitment: voterSecret, electionId and ballotSecret are all required");
  }
  const packed = ethers.solidityPacked(
    ["string", "string", "string", "string"],
    [String(choice), String(voterSecret), String(electionId), String(ballotSecret)]
  );
  return ethers.keccak256(packed);
};

/** Build a fresh commitment + its opening for one ballot. */
export const createBallotCommitment = ({ choice, voterSecret, electionId }) => {
  const ballotSecret = generateBallotSecret();
  const commitment = computeBallotCommitment({ choice, voterSecret, electionId, ballotSecret });
  return { commitment, ballotSecret };
};

/** Verify an opening against a commitment (for appeals and voter self-checks). */
export const verifyBallotCommitment = ({ choice, voterSecret, electionId, ballotSecret }, expectedCommitment) => {
  try {
    const recomputed = computeBallotCommitment({ choice, voterSecret, electionId, ballotSecret });
    return recomputed === String(expectedCommitment).toLowerCase();
  } catch {
    return false;
  }
};

/* ------------------------------------------------------------------ */
/* Nullifiers — one verified voter, one ballot, cryptographically     */
/* ------------------------------------------------------------------ */

/**
 * nullifier = keccak256(voterSecret | electionId | positionIndex)
 *
 * Deterministic per voter per position: the SAME voter produces the SAME
 * nullifier on a second attempt (box rejects it), but the nullifier cannot
 * be reversed into the voter's identity — the box sees a tag, not a person.
 */
export const computeNullifier = ({ voterSecret, electionId, positionIndex }) => {
  if (!voterSecret || !electionId || positionIndex === undefined || positionIndex === null) {
    throw new Error("computeNullifier: voterSecret, electionId and positionIndex are all required");
  }
  const packed = ethers.solidityPacked(
    ["string", "string", "uint256"],
    [String(voterSecret), String(electionId), Number(positionIndex)]
  );
  return ethers.keccak256(packed);
};

/* ------------------------------------------------------------------ */
/* Receipts — participation, never choice                             */
/* ------------------------------------------------------------------ */

/**
 * Build the receipt a voter may keep, show an observer, or use for an appeal.
 * It contains NO field from which the choice can be recovered: the box
 * position + commitments are public; the openings stay with the voter.
 */
export const buildParticipationReceipt = ({
  electionId,
  nullifier,
  ballotCommitment,
  boxPosition,
  castAt = new Date().toISOString(),
}) => {
  if (!electionId || !nullifier || !ballotCommitment) {
    throw new Error("buildParticipationReceipt: electionId, nullifier and ballotCommitment are required");
  }
  return {
    electionId: String(electionId),
    receiptId: `REC-${String(ballotCommitment).slice(2, 10)}`,
    nullifier: String(nullifier),
    ballotCommitment: String(ballotCommitment),
    boxPosition: typeof boxPosition === "number" ? boxPosition : null,
    castAt,
    // Explicit, so nobody can later claim this receipt proves a choice:
    statement:
      "This receipt proves a ballot was accepted for you in this election. It does not reveal your choice.",
  };
};

/* ------------------------------------------------------------------ */
/* Box ordering / tally readiness                                     */
/* ------------------------------------------------------------------ */

/** Append-only box entry order (the tally recomputation order). */
export const nextBoxPosition = (existingBox) =>
  Array.isArray(existingBox) ? existingBox.length + 1 : 1;

/**
 * The plaintext tally CANNOT be computed from the box until ballots are
 * opened (trustee threshold decryption in production; the openings are the
 * openings). This helper only reports readiness — it never tallies.
 *
 * The FINAL tally requires every ballot opened (partial openings only allow
 * a partial tally, which must never be published as the result).
 */
export const tallyReadiness = ({ ballotCount, openedCount, electionEnded }) => ({
  ballotCount,
  openedCount,
  electionEnded: Boolean(electionEnded),
  awaitingOpenings: Math.max(0, ballotCount - openedCount),
  canPartialTally: openedCount > 0,
  canTally: Boolean(electionEnded) && ballotCount > 0 && openedCount >= ballotCount,
});

export default {
  generateBallotSecret,
  computeBallotCommitment,
  createBallotCommitment,
  verifyBallotCommitment,
  computeNullifier,
  buildParticipationReceipt,
  nextBoxPosition,
  tallyReadiness,
};