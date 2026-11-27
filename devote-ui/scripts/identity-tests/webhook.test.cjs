/* Webhook security tests — run: node scripts/identity-tests/webhook.test.cjs */
process.env.SMILE_API_KEY = "test-api-key";
const assert = require("assert");
const crypto = require("crypto");

const { handler, _test } = require("../../netlify/functions/smile-callback.js");

const API_KEY = "test-api-key";
const validTs = new Date().toISOString();
const validSig = crypto.createHmac("sha256", API_KEY).update(validTs).digest("base64");

let pass = 0;
const ok = async (name, fn) => {
  try { await fn(); pass++; console.log("PASS -", name); }
  catch (e) { console.log("FAIL -", name, "|", e.message); process.exitCode = 1; }
};

const call = async (event) => {
  const res = await handler(event);
  return { status: res.statusCode, body: JSON.parse(res.body || "{}") };
};

(async () => {
  await ok("callback without signature/timestamp is REJECTED (no bypass)", async () => {
    const r = await call({
      httpMethod: "POST",
      headers: {},
      body: JSON.stringify({ partner_params: { job_id: "job-1" }, ResultCode: "1012" }),
    });
    assert.strictEqual(r.status, 401);
  });

  await ok("callback with wrong signature is REJECTED", async () => {
    const r = await call({
      httpMethod: "POST",
      headers: { "x-smile-signature": "wrong-sig", "x-smile-timestamp": validTs },
      body: JSON.stringify({ partner_params: { job_id: "job-1" }, ResultCode: "1012" }),
    });
    assert.strictEqual(r.status, 401);
  });

  await ok("valid callback with clear result is accepted", async () => {
    const r = await call({
      httpMethod: "POST",
      headers: { "x-smile-signature": validSig, "x-smile-timestamp": validTs },
      body: JSON.stringify({
        PartnerParams: { job_id: "job-clear", user_id: "u1" },
        result: { status: "clear", reason: "verified" },
      }),
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.status, "clear");
  });

  await ok("valid callback with spoof block maps to block + reason", () => {
    const d = _test.extractDisposition({
      PartnerParams: { job_id: "job-spoof" },
      result: { status: "block", reason: "spoof_detected" },
      id_fields: { first_name: "Billy", phone_number: "0712345678" },
      image_links: { selfie: "https://pathtoselfie" },
    });
    assert.strictEqual(d.jobId, "job-spoof");
    assert.strictEqual(d.providerResult.status, "block");
    assert.strictEqual(d.providerResult.reason, "spoof_detected");
    const flat = JSON.stringify(d);
    assert.ok(!flat.includes("Billy"), "no name in extraction");
    assert.ok(!flat.includes("pathtoselfie"), "no image link in extraction");
  });

  await ok("legacy v2-style payload maps to clear", () => {
    const d = _test.extractDisposition({
      partner_params: { job_id: "job-legacy" },
      Actions: { Return_Personal_Info: "Verified" },
      ResultCode: "1012",
    });
    assert.strictEqual(d.providerResult.status, "clear");
  });

  await ok("garbage result maps to error (fail-closed)", () => {
    const d = _test.extractDisposition({ PartnerParams: { job_id: "j" }, result: { status: "weird" } });
    assert.strictEqual(d.providerResult.status, "weird");
    const lib = require("../../netlify/functions/lib/identityDisposition.cjs");
    assert.strictEqual(lib.mapProviderDisposition(d.providerResult).verificationStatus, "error");
  });

  console.log(`\n${pass} passed` + (process.exitCode ? " (with failures)" : ", 0 failed"));
})();