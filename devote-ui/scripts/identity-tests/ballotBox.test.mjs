/* Tests for src/services/ballotBoxService.js with an injected fake store. */
import assert from "assert";
import path from "path";
import fs from "fs";
import os from "os";
import * as url from "url";

const firestoreShim = `
const __store = new Map();
const __colKey = (c) => "C:" + c.join("/");
const __docKey = (c, id) => "C:" + [...c, id].join("/");
export const collection = (db, ...segments) => ({ __coll: segments, segments });
export const doc = (db, ...segments) => ({ __doc: segments, segments });
export const setDoc = async (ref, data) => { __store.set(__docKey(ref.segments.slice(0, -1), ref.segments[ref.segments.length - 1]), structuredClone(data)); };
export const getDoc = async (ref) => {
  const d = __store.get(__docKey(ref.segments.slice(0, -1), ref.segments[ref.segments.length - 1]));
  return { exists: () => Boolean(d), data: () => d };
};
export const getDocs = async (q) => {
  const prefix = __colKey(q.segments);
  const docs = [];
  for (const [k, v] of __store) {
    if (k.startsWith(prefix + "/")) { const id = k.slice(prefix.length + 1); if (!id.includes("/")) docs.push({ id, data: () => v }); }
  }
  docs.sort((a, b) => (a.data().boxPosition || 0) - (b.data().boxPosition || 0));
  return { docs };
};
export const query = (coll, ...args) => ({ __query: true, segments: coll.segments });
export const orderBy = (field, dir) => ({ __order: true, field, dir: dir || "asc" });
export const limit = (n) => ({ __limit: n });
export const serverTimestamp = () => "server-ts";
`;

const HERE = import.meta.dirname;
const repo = path.resolve(HERE, "../../src/services");
const ETHERS = "file://" + path.resolve(HERE, "../../node_modules/ethers/lib.esm/index.js").replace(/\\/g, "/");
const dir = path.join(os.tmpdir(), "opencode", "boxtest");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');

for (const f of ["electionCrypto.js", "ballotBoxService.js"]) {
  let s = fs.readFileSync(path.join(repo, f), "utf8");
  s = s.replace(/from "\.\.\/firebase"/, 'from "./firebase-shim.mjs"')
       .replace(/from "\.\/electionCrypto"/, 'from "./electionCrypto.mjs"')
       .replace(/from "firebase\/firestore"/, 'from "./firestore-shim.mjs"')
       .replace(/from "ethers"/, 'from "./ethers-shim.mjs"');
  fs.writeFileSync(path.join(dir, f), s);
}
fs.writeFileSync(path.join(dir, "electionCrypto.mjs"), fs.readFileSync(path.join(dir, "electionCrypto.js"), "utf8"));

const Box = await import(url.pathToFileURL(path.join(dir, "ballotBoxService.js")).href);
const Crypto = await import(url.pathToFileURL(path.join(dir, "electionCrypto.mjs")).href);

let pass = 0;
const ok = async (name, fn) => {
  try { const r = await fn(); if (r === false) throw new Error("returned false"); pass++; console.log("PASS -", name); }
  catch (e) { console.log("FAIL -", name, "|", e.message); process.exitCode = 1; }
};

const ELECTION = "E-BRANCH-01";
const SECRET = "voter-pin-5678";

await ok("first ballot is accepted with a receipt", async () => {
  const r = await Box.castBallot({ electionId: ELECTION, choice: "CAND-A", voterSecret: SECRET, positionIndex: 0 });
  if (r.duplicate) return false;
  if (!r.receipt || !r.receipt.nullifier || r.receipt.boxPosition !== 1) return false;
  return Boolean(r.commitment && r.ballotSecret);
});

await ok("second ballot by the same voter for the same position is REJECTED", async () => {
  const r = await Box.castBallot({ electionId: ELECTION, choice: "CAND-B", voterSecret: SECRET, positionIndex: 0 });
  return r.duplicate === true;
});

await ok("hasBallot reports the box state", async () => {
  const yes = await Box.hasBallot({ electionId: ELECTION, voterSecret: SECRET, positionIndex: 0 });
  const otherVoter = await Box.hasBallot({ electionId: ELECTION, voterSecret: "someone-else", positionIndex: 0 });
  const otherPosition = await Box.hasBallot({ electionId: ELECTION, voterSecret: SECRET, positionIndex: 1 });
  return yes === true && otherVoter === false && otherPosition === false;
});

await ok("a different voter CAN vote (no cross-voter lockout)", async () => {
  const r = await Box.castBallot({ electionId: ELECTION, choice: "CAND-B", voterSecret: "voter-two-1111", positionIndex: 0 });
  return r.duplicate === false && r.receipt.boxPosition === 2;
});

await ok("the same voter CAN vote for a different position", async () => {
  const r = await Box.castBallot({ electionId: ELECTION, choice: "CAND-A", voterSecret: SECRET, positionIndex: 1 });
  return r.duplicate === false && r.receipt.boxPosition === 3;
});

await ok("box snapshot contains commitments only — no choice field", async () => {
  const box = await Box.getBallotBox({ electionId: ELECTION });
  if (box.length !== 3) return false;
  const flat = JSON.stringify(box).toLowerCase();
  return !flat.includes("cand-a") && !flat.includes("cand-b");
});

await ok("receipt states participation, not choice", async () => {
  const box = await Box.getBallotBox({ electionId: ELECTION });
  const first = box[0];
  const r = Crypto.buildParticipationReceipt({
    electionId: ELECTION, nullifier: first.nullifier, ballotCommitment: first.commitment, boxPosition: first.boxPosition, castAt: first.castAt,
  });
  return r.statement.includes("does not reveal your choice") && !JSON.stringify(r).toLowerCase().includes("cand-");
});

await ok("an opening can be submitted once and not replayed", async () => {
  const r1 = await Box.submitOpening({ electionId: ELECTION, choice: "CAND-A", voterSecret: SECRET, positionIndex: 0, ballotSecret: "0x" + "ab".repeat(8) });
  const r2 = await Box.submitOpening({ electionId: ELECTION, choice: "CAND-A", voterSecret: SECRET, positionIndex: 0, ballotSecret: "0x" + "ab".repeat(8) });
  return r1.duplicate === false && r2.duplicate === true;
});

await ok("openings do not leak into the public box snapshot", async () => {
  const box = await Box.getBallotBox({ electionId: ELECTION });
  return box.every((b) => !b.choice);
});

console.log(`\n${pass} passed` + (process.exitCode ? " (with failures)" : ", 0 failed"));
process.exit(process.exitCode || 0);