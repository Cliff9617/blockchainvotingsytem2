/* Tests for netlify/functions/lib/identityDisposition.cjs — run: node scripts/identity-tests/disposition.test.cjs */
const assert = require("assert");
const lib = require("../../netlify/functions/lib/identityDisposition.cjs");

let pass = 0;
const ok = (name, fn) => {
  try { fn(); pass++; console.log("PASS -", name); }
  catch (e) { console.log("FAIL -", name, "|", e.message); process.exitCode = 1; }
};

const COMMIT = "0x" + "a".repeat(64);
const SALT = "0x" + "b".repeat(32);

ok("pending record built with only allowed fields", () => {
  const r = lib.buildPendingRecord({ commitment: COMMIT, salt: SALT, electionId: "E1", idType: "KE_NATIONAL_ID" });
  assert.strictEqual(r.verificationStatus, "pending");
  assert.strictEqual(r.reviewState, "pending");
  assert.ok(!("nationalId" in r));
});

ok("pending record rejects bad commitment shape", () => {
  assert.throws(() => lib.buildPendingRecord({ commitment: "0x123", salt: SALT, electionId: "E1" }), lib.IdentitySchemaError);
});

ok("disposition patch: clear -> auto", () => {
  const p = lib.buildDispositionPatch({ providerResult: { status: "clear", smileJobId: "job-1" } });
  assert.strictEqual(p.verificationStatus, "clear");
  assert.strictEqual(p.reviewState, "auto");
  assert.ok(p.verifiedAt);
});

ok("disposition patch: block -> manual_review (appealable)", () => {
  const p = lib.buildDispositionPatch({ providerResult: { status: "block", reason: "spoof_detected", smileJobId: "j2" } });
  assert.strictEqual(p.verificationStatus, "block");
  assert.strictEqual(p.reviewState, "manual_review");
  assert.strictEqual(p.verificationReason, "spoof_detected");
});

ok("disposition patch: attention never blocks", () => {
  const p = lib.buildDispositionPatch({ providerResult: { status: "attention", reason: "document_copy_detected" } });
  assert.strictEqual(p.verificationStatus, "attention");
});

ok("disposition patch: garbage -> error", () => {
  const p = lib.buildDispositionPatch({ providerResult: null });
  assert.strictEqual(p.verificationStatus, "error");
});

ok("forbidden provider fields are rejected in writes", () => {
  assert.throws(() => lib.assertNoForbiddenFields({ verificationStatus: "clear", image_links: { selfie: "https://..." } }), lib.IdentitySchemaError);
  assert.throws(() => lib.assertNoForbiddenFields({ id_fields: { first_name: "x" } }), lib.IdentitySchemaError);
});

ok("sanitizeRecord drops everything not allowlisted", () => {
  const s = lib.sanitizeRecord({ commitment: COMMIT, nationalId: "123", evil: "x" });
  assert.deepStrictEqual(Object.keys(s), ["commitment"]);
});

ok("smile v3 mapped: verified/attention/block/error", () => {
  assert.strictEqual(lib.mapProviderDisposition({ status: "verified" }).verificationStatus, "error"); // unknown status -> error
  assert.strictEqual(lib.mapProviderDisposition({ status: "clear" }).verificationStatus, "clear");
});

console.log(`\n${pass} passed` + (process.exitCode ? " (with failures)" : ", 0 failed"));