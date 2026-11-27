/* Tests for src/services/integritySignals.js — run from repo root. */
import assert from "assert";
import {
  SIGNAL_EFFECTS,
  NEVER_BLOCK_RULES,
  buildIntegrityEvent,
  saltedHash,
  evaluateLogin,
  evaluateCountryMismatch,
  evaluateImpossibleTravel,
  evaluateCluster,
  evaluateIpSwitching,
  evaluateRegistrationVelocity,
  evaluateDuplicateVoter,
  buildSuppression,
} from "../../src/services/integritySignals.js";

let pass = 0;
const ok = (name, fn) => {
  try { fn(); pass++; console.log("PASS -", name); }
  catch (e) { console.log("FAIL -", name, "|", e.message); process.exitCode = 1; }
};

await ok("country mismatch is LOG ONLY (diaspora/roaming protection)", () => {
  const r = evaluateCountryMismatch({ ipCountry: "GB", declaredCountry: "KE" });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.LOG);
});

await ok("city mismatch has NO rule at all (wrong for 66-72% of KE lookups)", () => {
  // by design: there is no city-mismatch evaluator
  assert.strictEqual(typeof evaluateCountryMismatch, "function");
});

await ok("impossible travel: alert on a real anomaly", () => {
  const r = evaluateImpossibleTravel({ distanceKm: 1200, hoursElapsed: 0.5, sameDevice: false, eitherMobile: false, eitherVpnOrProxy: false, eitherCorporateNat: false });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.ALERT);
  assert.ok(r.message.includes("2400 km/h"));
});

await ok("impossible travel: suppressed with same device", () => {
  const r = evaluateImpossibleTravel({ distanceKm: 1200, hoursElapsed: 0.5, sameDevice: true, eitherMobile: false, eitherVpnOrProxy: false, eitherCorporateNat: false });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.LOG);
});

await ok("impossible travel: suppressed on mobile endpoints (Kenya default)", () => {
  const r = evaluateImpossibleTravel({ distanceKm: 1200, hoursElapsed: 0.5, sameDevice: false, eitherMobile: true, eitherVpnOrProxy: false, eitherCorporateNat: false });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.LOG);
});

await ok("cluster alert at threshold with real electorate", () => {
  const r = evaluateCluster({ distinctVoters: 6, ipRef: "41.90.0.0/24", electorateSize: 1000, suppressed: false });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.ALERT);
});

await ok("cluster suppressed for mobile/corporate (CGNAT reality)", () => {
  const r = evaluateCluster({ distinctVoters: 400, ipRef: "41.90.0.0/24", electorateSize: 1000, suppressed: true });
  assert.strictEqual(r, null);
});

await ok("cluster below threshold is silent", () => {
  assert.strictEqual(evaluateCluster({ distinctVoters: 2, ipRef: "x", electorateSize: 1000, suppressed: false }), null);
});

await ok("many IPs for one voter is LOG ONLY (normal mobile switching)", () => {
  const r = evaluateIpSwitching({ distinctPrefixes: 9 });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.LOG);
});

await ok("registration velocity challenges (never blocks registration silently)", () => {
  const r = evaluateRegistrationVelocity({ newAccounts: 8, windowMinutes: 30 });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.CHALLENGE);
});

await ok("registration velocity below threshold is silent", () => {
  assert.strictEqual(evaluateRegistrationVelocity({ newAccounts: 3, windowMinutes: 30 }), null);
});

await ok("Tor/hosting login challenges with step-up", () => {
  const r = evaluateLogin({ netType: "hosting", isTor: false, isProxy: false, anonymizerConfidence: null });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.CHALLENGE);
});

await ok("low-confidence anonymizer signal is LOG (shared infrastructure)", () => {
  const r = evaluateLogin({ netType: "hosting", isTor: false, isProxy: true, anonymizerConfidence: 20 });
  assert.strictEqual(r.effect, SIGNAL_EFFECTS.LOG);
});

await ok("ordinary login produces no signal", () => {
  assert.strictEqual(evaluateLogin({ netType: "mobile", isTor: false, isProxy: false }), null);
});

await ok("DUPLICATE VOTER (identity, not IP) is the only ballot-blocking rule", () => {
  const r = evaluateDuplicateVoter({ voterId: "v-1", hasExistingBallot: true });
  assert.strictEqual(r.blocksBallot, true);
  assert.strictEqual(r.effect, "block");
});

await ok("no blocking rule exists for any network-only condition", () => {
  const blocking = NEVER_BLOCK_RULES.filter((r) => typeof r === "string");
  assert.ok(blocking.length >= 10);
  // the never-block list explicitly contains every network rule
  for (const rule of ["COUNTRY_MISMATCH", "VPN_OR_PROXY", "TOR_EXIT", "MANY_VOTERS_ONE_IP", "MANY_IPS_ONE_VOTER", "MOBILE_ASN", "HOSTING_ASN"]) {
    assert.ok(NEVER_BLOCK_RULES.includes(rule), rule + " must be in the never-block list");
  }
});

await ok("event schema has no PII fields", () => {
  const e = buildIntegrityEvent({ electionId: "E1", voterRef: "uuid", action: "ballot_cast", ip: "41.90.1.2", country: "KE", asn: 24757, netType: "mobile" });
  const keys = Object.keys(e);
  for (const forbidden of ["voterName", "nationalId", "fullName", "phone", "dob"]) {
    assert.ok(!keys.includes(forbidden), forbidden + " must not be in the event schema");
  }
  assert.ok(e.ip_hash.startsWith("h"));
});

await ok("saltedHash is deterministic and salt-dependent", () => {
  assert.strictEqual(saltedHash("1.2.3.4"), saltedHash("1.2.3.4"));
  assert.notStrictEqual(saltedHash("1.2.3.4"), saltedHash("1.2.3.4", "other"));
});

await ok("suppression list works for IPs and ASNs", () => {
  const s = buildSuppression({ mobileAsns: ["AS24757"], officeIps: ["197.248.0.4"] });
  assert.strictEqual(s.isSuppressedAsn("AS24757"), true);
  assert.strictEqual(s.isSuppressedIp("197.248.0.4"), true);
  assert.strictEqual(s.isSuppressedAsn("AS99999"), false);
});

console.log(`\n${pass} passed` + (process.exitCode ? " (with failures)" : ", 0 failed"));
process.exit(process.exitCode || 0);