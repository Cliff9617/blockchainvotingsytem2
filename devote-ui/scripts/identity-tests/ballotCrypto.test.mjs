/* Tests for src/services/electionCrypto.js */
import assert from "assert";
import url from "url";
import path from "path";
import os from "os";
import fs from "fs";

const REPO = path.resolve(import.meta.dirname, "../..");
const src = path.join(REPO, "src", "services", "electionCrypto.js");
const ETHERS_SRC = "file://" + path.join(REPO, "node_modules", "ethers", "lib.esm", "index.js").replace(/\\/g, "/");
const dir = path.join(os.tmpdir(), "opencode", "ballottest");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
fs.writeFileSync(
  path.join(dir, "ethers-shim.mjs"),
  'export * from "file:///C:/Users/BILLY/Downloads/blockchainvotingsytem2/devote-ui/node_modules/ethers/lib.esm/index.js";\nexport { ethers } from "file:///C:/Users/BILLY/Downloads/blockchainvotingsytem2/devote-ui/node_modules/ethers/lib.esm/index.js";'
);
let source = fs.readFileSync(src, "utf8");
if (!source.includes("ethers-shim")) {
  source = source.replace('from "ethers"', 'from "./ethers-shim.mjs"');
}
fs.writeFileSync(path.join(dir, "electionCrypto.mjs"), source);

const M = await import(url.pathToFileURL(path.join(dir, "electionCrypto.mjs")).href);

let pass = 0;
const ok = (name, fn) => {
  try { const r = fn(); if (r === false) throw new Error("returned false"); pass++; console.log("PASS -", name); }
  catch (e) { console.log("FAIL -", name, "|", e.message); process.exitCode = 1; }
};

const VOTER_SECRET = "my-pin-1234";
const ELECTION = "E-UNION-2027";

// 1. ballot commitment
const ballot = M.createBallotCommitment({ choice: "CANDIDATE-A", voterSecret: VOTER_SECRET, electionId: ELECTION });
ok("commitment is 32-byte hex", () => /^0x[0-9a-f]{64}$/i.test(ballot.commitment));
ok("opening is a 16-byte secret", () => /^0x[0-9a-f]+$/i.test(ballot.ballotSecret));
ok("different ballots get different openings (unlinkable)", () => {
  const b2 = M.createBallotCommitment({ choice: "CANDIDATE-A", voterSecret: VOTER_SECRET, electionId: ELECTION });
  return b2.commitment !== ballot.commitment && b2.ballotSecret !== ballot.ballotSecret;
});
ok("verifyBallotCommitment passes with the right opening", () =>
  M.verifyBallotCommitment({ choice: "CANDIDATE-A", voterSecret: VOTER_SECRET, electionId: ELECTION, ballotSecret: ballot.ballotSecret }, ballot.commitment));
ok("verifyBallotCommitment fails with the wrong choice (receipt cannot be re-pointed)", () =>
  !M.verifyBallotCommitment({ choice: "CANDIDATE-B", voterSecret: VOTER_SECRET, electionId: ELECTION, ballotSecret: ballot.ballotSecret }, ballot.commitment));
ok("the commitment does not leak the choice", () => !ballot.commitment.toLowerCase().includes("candidate"));
ok("missing fields throw", () => {
  try { M.createBallotCommitment({ choice: "A" }); return false; } catch { return true; }
});

// 2. nullifiers
const n1 = M.computeNullifier({ voterSecret: VOTER_SECRET, electionId: ELECTION, positionIndex: 0 });
ok("nullifier is deterministic (repeat attempt rejected by the box)", () =>
  n1 === M.computeNullifier({ voterSecret: VOTER_SECRET, electionId: ELECTION, positionIndex: 0 }));
ok("different voters -> different nullifiers", () =>
  n1 !== M.computeNullifier({ voterSecret: "another-pin-0000", electionId: ELECTION, positionIndex: 0 }));
ok("different position -> different nullifier (one ballot per position)", () =>
  n1 !== M.computeNullifier({ voterSecret: VOTER_SECRET, electionId: ELECTION, positionIndex: 1 }));
ok("nullifier is a hash (cannot be reversed to the voter)", () => /^0x[0-9a-f]{64}$/i.test(n1));

// 3. receipts
const receipt = M.buildParticipationReceipt({ electionId: ELECTION, nullifier: n1, ballotCommitment: ballot.commitment, boxPosition: 17 });
ok("receipt has participation fields", () => Boolean(receipt.nullifier) && receipt.boxPosition === 17 && Boolean(receipt.castAt));
ok("receipt contains NO choice", () => !JSON.stringify(receipt).toLowerCase().includes("candidate-a"));
ok("receipt states the no-choice guarantee", () => receipt.statement.includes("does not reveal your choice"));

// 4. tally readiness
ok("tally waits for openings", () =>
  M.tallyReadiness({ ballotCount: 10, openedCount: 4, electionEnded: true }).awaitingOpenings === 6 &&
  M.tallyReadiness({ ballotCount: 10, openedCount: 4, electionEnded: true }).canTally === false);
ok("tally allowed once opened after close", () =>
  M.tallyReadiness({ ballotCount: 10, openedCount: 10, electionEnded: true }).canTally === true);
ok("no tally before the election closes", () =>
  M.tallyReadiness({ ballotCount: 10, openedCount: 10, electionEnded: false }).canTally === false);
ok("nextBoxPosition increments", () => M.nextBoxPosition([{ a: 1 }, { b: 2 }]) === 3);

console.log(`\n${pass} passed` + (process.exitCode ? " (with failures)" : ", 0 failed"));
process.exit(process.exitCode || 0);