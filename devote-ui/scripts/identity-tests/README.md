# Identity Verification Tests

Run from `devote-ui/`:

```bash
node scripts/identity-tests/disposition.test.cjs    # 9 assertions - disposition mapping + PII allowlist guard
node scripts/identity-tests/webhook.test.cjs        # 6 assertions - webhook signature enforcement + PII-leak checks
```

## The ESM service tests

`src/services/identityVerificationService.js` is an ESM module written for the
browser (CRA). To unit-test it under plain Node, copy it into a scratch dir
with a shim that re-exports `ethers` from `devote-ui/node_modules`, then run the
suite (25 assertions: commitment determinism, cross-election reuse, salt
enforcement, review-state routing, attributability). Pattern:

```
scratch/
  package.json                 {"type":"module"}
  identityVerificationService.mjs   (copy of the src file, import patched to ./ethers-shim.mjs)
  ethers-shim.mjs              export * from "<abspath>/node_modules/ethers/lib.esm/index.js"
```

These two CJS suites above cover all security-critical behaviour (allowlist
guard, mandatory signature, no-PII extraction); the ESM suite additionally
covers the commitment math.