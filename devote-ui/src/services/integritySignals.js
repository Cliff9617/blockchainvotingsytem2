/**
 * Integrity Signals — IP and behavioural anomaly detection for elections.
 *
 * DESIGN RULE (from deployment research on Kenyan networks): IP data is a
 * weak prior, never evidence. In Africa, 66-72% of IP geolocation lookups
 * are wrong by more than 100 km, mobile median error is ~200 km, and
 * carrier-grade NAT means hundreds of legitimate voters share one IP. So:
 *
 *   - EVERY rule below returns an ALERT for human review. No rule blocks a
 *     ballot, ever, on network data alone.
 *   - The only rule that may invalidate a ballot is duplicate voter IDENTITY
 *     (one verified voter = one ballot) — an identity rule, not an IP rule.
 *   - Suppression lists (mobile/corporate ASNs, office IPs) prevent the
 *     false-positive floods that make security tooling useless.
 *
 * All functions are pure and org-agnostic: the "election" is just a context
 * id, and document types / voter registries are config, not code.
 */

/** Which rules can produce which effect. NEVER hard-block on network data. */
export const SIGNAL_EFFECTS = {
  LOG: "log", // recorded, reported post-election
  ALERT: "alert", // human review queue
  CHALLENGE: "challenge", // step-up OTP before continuing (login only)
};

export const NEVER_BLOCK_RULES = [
  "CITY_MISMATCH",
  "COUNTRY_MISMATCH",
  "VPN_OR_PROXY",
  "TOR_EXIT",
  "MANY_VOTERS_ONE_IP",
  "MANY_IPS_ONE_VOTER",
  "MOBILE_ASN",
  "HOSTING_ASN",
  "GEO_UNRELIABLE",
  "BOT_SCORE",
];

/**
 * Canonical event shape (what the server logs). IP is personal data under the
 * Kenya DPA 2019 — the retention schedule lives in the privacy notice.
 */
export const buildIntegrityEvent = ({
  electionId,
  voterRef, // pseudonymous id — never the member's name
  action, // login | otp_sent | otp_ok | ballot_cast | receipt_view
  ip,
  country,
  city,
  accuracyRadiusKm,
  asn,
  asnOrg,
  netType, // mobile | broadband | hosting | unknown
  deviceRef,
  declaredResidence,
  at = new Date().toISOString(),
}) => ({
  election_id: electionId,
  voter_ref: voterRef,
  action,
  ip,
  ip_hash: ip ? saltedHash(ip) : null,
  country: country || null,
  city: city || null, // UNRELIABLE in Kenya — stored, never acted on
  accuracy_radius_km: typeof accuracyRadiusKm === "number" ? accuracyRadiusKm : null,
  asn: asn || null,
  asn_org: asnOrg || null,
  net_type: netType || "unknown",
  device_ref: deviceRef || null,
  declared_residence: declaredResidence || null,
  at,
});

/** Stable salted hash so duplicate analysis survives raw-IP deletion. */
export const saltedHash = (value, salt = "integrity-v1") => {
  // FNV-1a style string hash — deterministic, non-reversible, good enough for
  // clustering (not a security boundary; the raw IP is the data of record).
  let h = 0x811c9dc5;
  const input = String(salt) + ":" + String(value);
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return "h" + (h >>> 0).toString(16);
};

/**
 * R2/R9/R10-ish: login-time challenges (never ballot-time).
 * challenge, not block: a hosting/Tor/proxy IP on LOGIN steps up OTP.
 */
export const evaluateLogin = ({ netType, isTor, isProxy, anonymizerConfidence }) => {
  if (netType === "hosting" || isTor || isProxy) {
    const conf = typeof anonymizerConfidence === "number" ? anonymizerConfidence : null;
    // MaxMind guidance: confidence 1-45 = shared infrastructure (noise);
    // 50-75 = mixed; 80-99 = actionable. Treat low confidence as noise.
    if (conf !== null && conf < 50) {
      return { rule: "ANON_LOW_CONFIDENCE", effect: SIGNAL_EFFECTS.LOG, message: "Anonymizer signal below actionable threshold" };
    }
    return { rule: "ANON_SIGNAL", effect: SIGNAL_EFFECTS.CHALLENGE, message: "Step-up verification required for this network" };
  }
  return null;
};

/**
 * R1: country mismatch — LOG ONLY. Diaspora, roaming and mis-geolocation are
 * all common and legitimate.
 */
export const evaluateCountryMismatch = ({ ipCountry, declaredCountry }) => {
  if (!ipCountry || !declaredCountry) return null;
  if (ipCountry === declaredCountry) return null;
  return {
    rule: "COUNTRY_MISMATCH",
    effect: SIGNAL_EFFECTS.LOG,
    message: `IP country (${ipCountry}) differs from declared country (${declaredCountry})`,
  };
};

/** R5: impossible travel — ALERT ONLY, with suppression. */
export const evaluateImpossibleTravel = ({
  distanceKm, hoursElapsed, sameDevice, eitherMobile, eitherVpnOrProxy, eitherCorporateNat,
}) => {
  if (typeof distanceKm !== "number" || typeof hoursElapsed !== "number" || hoursElapsed <= 0) return null;
  const speed = distanceKm / hoursElapsed;
  if (!(speed > 900) || distanceKm < 300 || hoursElapsed >= 2) return null;
  // Suppression: same device, mobile/roaming/VPN/corporate-NAT endpoints —
  // the "travel" is almost certainly a network artefact, not a person.
  if (sameDevice || eitherMobile || eitherVpnOrProxy || eitherCorporateNat) {
    return { rule: "IMPOSSIBLE_TRAVEL_SUPPRESSED", effect: SIGNAL_EFFECTS.LOG, message: "Velocity alert suppressed (device/network continuity)" };
  }
  return { rule: "IMPOSSIBLE_TRAVEL", effect: SIGNAL_EFFECTS.ALERT, message: `${Math.round(speed)} km/h implied between logins` };
};

/**
 * R3/R4: ballot velocity + voter clustering — ALERT with mandatory suppression.
 * Kenyan mobile IPs are shared by hundreds of subscribers by default.
 */
export const evaluateCluster = ({ distinctVoters, ipRef, electorateSize, suppressed }) => {
  if (suppressed) return null;
  const threshold = Math.max(5, Math.round((electorateSize || 0) * 0.005));
  if (distinctVoters >= threshold) {
    return {
      rule: "MANY_VOTERS_ONE_IP",
      effect: SIGNAL_EFFECTS.ALERT,
      message: `${distinctVoters} distinct voters from one IP/${ipRef || "24"} (threshold ${threshold}) — review, never block`,
    };
  }
  return null;
};

/** R6: many IPs for one voter in 24h — LOG ONLY (normal mobile switching). */
export const evaluateIpSwitching = ({ distinctPrefixes }) =>
  typeof distinctPrefixes === "number" && distinctPrefixes > 5
    ? { rule: "MANY_IPS_ONE_VOTER", effect: SIGNAL_EFFECTS.LOG, message: `${distinctPrefixes} distinct /24s in 24h` }
    : null;

/**
 * R7: registration velocity — the highest-signal IP rule (pre-ballot and
 * reversible). Challenge, not hard block.
 */
export const evaluateRegistrationVelocity = ({ newAccounts, windowMinutes }) =>
  typeof newAccounts === "number" && newAccounts > 5 && windowMinutes <= 60
    ? { rule: "REGISTRATION_VELOCITY", effect: SIGNAL_EFFECTS.CHALLENGE, message: `${newAccounts} new accounts from one IP in ${windowMinutes} min` }
    : null;

/**
 * The ONLY blocking rule in the entire module — and it is IDENTITY-based,
 * not IP-based: one verified voter = one ballot.
 */
export const evaluateDuplicateVoter = ({ voterId, hasExistingBallot }) =>
  hasExistingBallot
    ? { rule: "DUPLICATE_VOTER", effect: "block", message: `Voter ${voterId} already cast a ballot`, blocksBallot: true }
    : null;

/**
 * Compile the full suppression list. Everything here must be maintained and
 * PUBLISHED — suppression is how you avoid disenfranchising at scale.
 */
export const buildSuppression = ({ mobileAsns = [], corporateAsns = [], officeIps = [], campusIps = [] }) => {
  const ipSet = new Set([...officeIps, ...campusIps]);
  const asnSet = new Set([...mobileAsns, ...corporateAsns]);
  return {
    asns: asnSet,
    ips: ipSet,
    isSuppressedIp: (ip) => ipSet.has(ip),
    isSuppressedAsn: (asn) => asnSet.has(String(asn)),
  };
};

/** Retention schedule data-handlers can publish verbatim. */
export const RETENTION = {
  raw: "election window + 90 days, then deleted",
  hashed: "salted ip_hash + country + asn retained for trend reporting",
  aggregates: "anomaly report counts retained indefinitely (no personal data)",
};

export default {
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
  RETENTION,
};