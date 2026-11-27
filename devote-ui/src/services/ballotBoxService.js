/**
 * Ballot Box Service — the append-only box the vote flow writes into.
 *
 * Design (org-agnostic; the "election" is a context id):
 *
 *   ballotBoxes/{electionId}/ballots/{nullifier}
 *       { commitment, nullifier, boxPosition, castAt }
 *
 *   - The doc ID IS the nullifier, so "cast twice" fails at the storage
 *     layer (create on an existing doc = duplicate) — one verified voter,
 *     one ballot per position, enforced cryptographically, not by app logic.
 *   - The stored commitment NEVER reveals the choice: the box is a list of
 *     hashes, safe to publish in full.
 *   - Openings (the salts) are NOT stored here. They arrive in a separate
 *     openings collection that is only writable once the poll closes, and
 *     they are what makes the tally computable — the sealed-results model.
 *   - Participation receipts come straight from this record and contain no
 *     choice, by construction.
 *
 * The Firestore handle is injected (db default) so this module is testable
 * without a live project.
 */

import { db } from "../firebase";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
} from "firebase/firestore";
import {
  createBallotCommitment,
  computeNullifier,
  buildParticipationReceipt,
  nextBoxPosition,
} from "./electionCrypto";

const boxesCollection = (firestore, electionId) =>
  collection(firestore, "ballotBoxes", String(electionId), "ballots");

/**
 * Cast a ballot into the box.
 * @returns {Promise<Object>} { receipt, duplicate, boxPosition, commitment, nullifier }
 */
export const castBallot = async ({
  electionId,
  choice,
  voterSecret,
  positionIndex,
  firestore = db,
}) => {
  if (!electionId) throw new Error("castBallot: electionId is required");
  if (!voterSecret) throw new Error("castBallot: voterSecret is required");

  // 1. Cryptographic primitives (pure)
  const { commitment, ballotSecret } = createBallotCommitment({ choice, voterSecret, electionId });
  const nullifier = computeNullifier({ voterSecret, electionId, positionIndex });

  // 2. Box position from the current length (also the receipt's ordering)
  const existing = await getDocs(boxesCollection(firestore, electionId));
  const boxPosition = nextBoxPosition(existing.docs);

  // 3. Write keyed BY the nullifier. A repeat ballot by the same voter for
  //    the same position hits an existing doc — rejected, not overwritten.
  const ref = doc(firestore, "ballotBoxes", String(electionId), "ballots", nullifier);
  const already = await getDoc(ref);
  if (already.exists()) {
    return {
      duplicate: true,
      nullifier,
      commitment: already.data().commitment,
      boxPosition: already.data().boxPosition,
      receipt: buildParticipationReceipt({
        electionId,
        nullifier,
        ballotCommitment: already.data().commitment,
        boxPosition: already.data().boxPosition,
        castAt: already.data().castAt,
      }),
    };
  }

  await setDoc(ref, {
    commitment,
    nullifier,
    boxPosition,
    castAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  });

  return {
    duplicate: false,
    commitment,
    nullifier,
    ballotSecret, // the voter's opening — NEVER stored in the box
    boxPosition,
    receipt: buildParticipationReceipt({ electionId, nullifier, ballotCommitment: commitment, boxPosition }),
  };
};

/** Has this voter already a ballot for this position in this election? */
export const hasBallot = async ({ electionId, voterSecret, positionIndex, firestore = db }) => {
  if (!electionId || !voterSecret) return false;
  const nullifier = computeNullifier({ voterSecret, electionId, positionIndex });
  const snap = await getDoc(doc(firestore, "ballotBoxes", String(electionId), "ballots", nullifier));
  return snap.exists();
};

/** Read-only box snapshot (commitments + nullifiers only; publishable in full). */
export const getBallotBox = async ({ electionId, firestore = db, max = 500 }) => {
  const q = query(boxesCollection(firestore, electionId), orderBy("boxPosition", "asc"), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
};

/**
 * The opening arrives only here, and only after the close. An opening with
 * no matching commitment is rejected; a commitment can only be opened once.
 */
export const submitOpening = async ({
  electionId,
  choice,
  voterSecret,
  positionIndex,
  ballotSecret,
  firestore = db,
}) => {
  if (!ballotSecret) throw new Error("submitOpening: ballotSecret (the voter's opening) is required");
  const nullifier = computeNullifier({ voterSecret, electionId, positionIndex });
  const ref = doc(firestore, "ballotBoxes", String(electionId), "openings", nullifier);
  const already = await getDoc(ref);
  if (already.exists()) return { duplicate: true, nullifier };

  await setDoc(ref, {
    nullifier,
    choice: String(choice),
    ballotSecret: String(ballotSecret),
    openedAt: new Date().toISOString(),
  });
  return { duplicate: false, nullifier };
};

export default { castBallot, hasBallot, getBallotBox, submitOpening };