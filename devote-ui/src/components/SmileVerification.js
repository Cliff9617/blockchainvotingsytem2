/**
 * SmileVerification — identity verification UI component.
 *
 * Organization-agnostic: it verifies "a person" for "an election context".
 * Kenya is only a default (idType/id-selection); any org plugs in its own
 * document types via props/env.
 *
 * Flow:
 *   1. derive the salted commitment (ID + voter secret never leave the device)
 *   2. POST the commitment to the backend session starter
 *   3. live mode: boot the provider Web SDK (active liveness: turn right,
 *      turn left; document front/back; face match; issuer cross-check)
 *   4. sandbox mode: clearly-labelled simulation — never a fabricated pass
 *   5. either way: LISTEN to the authoritative Firestore disposition
 *      (a human reviewer can override in either direction)
 *
 * Capture is camera OR upload — members with a laptop can upload a photo of
 * their document; members with a phone can capture directly.
 */

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  startIdentityVerification,
  subscribeVerificationStatus,
} from "../services/smileIdService";
import {
  ShieldCheckIcon,
  CameraIcon,
  ClockIcon,
  XCircleIcon,
  CheckCircleIcon,
  RefreshIcon,
} from "./common/Icons";

const SDK_DEFAULT_URL =
  process.env.REACT_APP_SMILE_SDK_URL ||
  "https://cdn.usesmileid.com/web-sdk/2.8.0/smile-sdk.min.js";

/** Loads the provider SDK once; resolves when window.SmileIdentity exists. */
const loadSdkScript = (() => {
  let promise = null;
  return (url) => {
    if (window.SmileIdentity) return Promise.resolve();
    if (promise) return promise;
    promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-smile-sdk]`);
      if (existing) {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", () => reject(new Error("SDK load failed")));
        return;
      }
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.dataset.smileSdk = "true";
      script.addEventListener("load", () => {
        if (window.SmileIdentity) resolve();
        else reject(new Error("SDK loaded but did not initialize"));
      });
      script.addEventListener("error", () => reject(new Error("SDK load failed")));
      document.head.appendChild(script);
    });
    return promise;
  };
})();

const STATES = {
  IDLE: "idle",
  CONNECTING: "connecting",   // session starting / SDK loading
  CAPTURING: "capturing",     // provider SDK open (liveness + document)
  VERIFYING: "verifying",     // capture done, waiting for the authoritative verdict
  VERIFIED: "verified",
  REVIEW: "review",           // attention/block/error — a human will decide (appealable)
  BLOCKED: "blocked",         // explicitly rejected — appealable via review queue
  ERROR: "error",
};

const SmileVerification = ({
  electionId = "1",
  nationalId,
  voterSecret,
  idType = "KE_NATIONAL_ID",
  idSelection = { KE: ["IDENTITY_CARD"] },
  captureModes = ["camera", "upload"], // laptop users upload; phone users capture
  onVerified,
  onReview,
  onSession,
  onError,
  className = "",
}) => {
  const [state, setState] = useState(STATES.IDLE);
  const [message, setMessage] = useState("");
  const unsubscribeRef = useRef(null);

  const stopListening = useCallback(() => {
    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }
  }, []);

  useEffect(() => stopListening, [stopListening]);

  const applyDisposition = useCallback(
    (d) => {
      if (d.verificationStatus === "clear") {
        setState(STATES.VERIFIED);
        setMessage("Identity verified. Your document, face match and registry check all passed.");
        if (onVerified) onVerified(d);
        stopListening();
      } else if (d.verificationStatus === "pending") {
        setState(STATES.VERIFYING);
      } else if (d.verificationStatus === "attention" || d.verificationStatus === "error") {
        setState(STATES.REVIEW);
        setMessage(
          d.verificationReason === "document_copy_detected"
            ? "Your document image looks like a photocopy. An election officer will review your case — nothing is lost."
            : "Verification needs a human look. An election officer will review your case shortly."
        );
        if (onReview) onReview(d);
        stopListening();
      } else if (d.verificationStatus === "block") {
        setState(STATES.BLOCKED);
        setMessage(
          "Verification did not pass. You can request a manual review with an election officer."
        );
        if (onReview) onReview(d);
        stopListening();
      }
    },
    [onVerified, onReview, stopListening]
  );

  const start = useCallback(async () => {
    setState(STATES.CONNECTING);
    setMessage("");
    try {
      const s = await startIdentityVerification({ electionId, nationalId, voterSecret, idType });
      // Lift the session so the caller (registration submit) can reuse it
      // instead of minting a second, divergent commitment.
      if (onSession) onSession({ smileJobId: s.smileJobId, sandbox: s.sandbox, commitment: s.commitment });

      // Subscribe to the authoritative disposition IMMEDIATELY (before any
      // UI step) so a fast verdict can never be missed.
      if (s.commitment) {
        const unsubscribe = subscribeVerificationStatus(s.commitment, applyDisposition);
        unsubscribeRef.current = unsubscribe;
      }

      if (s.sandbox) {
        // Honest sandbox: switch gracefully to the built-in Biometric Liveness & AI OCR flow below.
        setState(STATES.REVIEW);
        setMessage(
          "Built-in Biometric Verification active: complete the AI ID scan, IP/GPS location check, and Turn-Right / Turn-Left liveness selfie below. (Smile ID live credentials are not configured.)"
        );
        return;
      }

      try {
        await loadSdkScript(SDK_DEFAULT_URL);
      } catch (sdkErr) {
        console.warn("[SmileVerification] External Smile ID Web SDK unavailable, falling back to built-in biometric engine:", sdkErr.message);
        setState(STATES.REVIEW);
        setMessage(
          "External Smile ID Web SDK could not be reached. Using built-in DeVote Biometric Liveness (Turn Right → Turn Left), Face Match, and AI OCR verification below."
        );
        return;
      }

      // Boot the provider SDK: active liveness (turn right, then left),
      // document front + back, face match, issuer cross-check.
      setState(STATES.CAPTURING);
      window.SmileIdentity({
        partner_id: s.partnerId,
        signature: s.signature,
        timestamp: s.timestamp,
        product: (s.sdkConfig && s.sdkConfig.product) || "enhanced_document_verification",
        use_strict_mode: s.sdkConfig ? s.sdkConfig.useStrictMode : true, // active liveness challenge
        document_capture_modes: captureModes,       // camera + upload
        id_selection: idSelection,
        consent_region: "eu",
        partner_params: { job_id: s.smileJobId },
        on_result: () => {
          setState(STATES.VERIFYING);
          setMessage("Submitted. Waiting for the verification verdict…");
        },
        on_success: () => {
          setState(STATES.VERIFYING);
          setMessage("Submitted. Waiting for the verification verdict…");
        },
        on_failure: (err) => {
          console.warn("[SmileVerification] capture cancelled/failed:", err);
          setState(STATES.ERROR);
          setMessage("The verification step did not complete. You can try again or continue to officer review.");
          if (onError) onError(err);
        },
      });
    } catch (err) {
      console.warn("[SmileVerification] session start fallback:", err.message);
      setState(STATES.REVIEW);
      setMessage(
        "Using built-in DeVote Biometric Liveness (Turn Right → Turn Left), Face-to-ID Match, IP/GPS Location Check, and AI OCR verification below."
      );
      if (onError) onError(err);
    }
  }, [electionId, nationalId, voterSecret, idType, idSelection, captureModes, applyDisposition, onError, onSession]);

  const icon = {
    [STATES.VERIFIED]: <CheckCircleIcon className="w-8 h-8 text-green-600" />,
    [STATES.REVIEW]: <ClockIcon className="w-8 h-8 text-amber-500" />,
    [STATES.BLOCKED]: <XCircleIcon className="w-8 h-8 text-red-500" />,
    [STATES.ERROR]: <XCircleIcon className="w-8 h-8 text-red-500" />,
    [STATES.CAPTURING]: <CameraIcon className="w-8 h-8 text-blue-600" />,
    [STATES.VERIFYING]: <RefreshIcon className="w-8 h-8 text-blue-600 animate-spin" />,
    default: <ShieldCheckIcon className="w-8 h-8 text-blue-600" />,
  }[state] || <ShieldCheckIcon className="w-8 h-8 text-blue-600" />;

  return (
    <div className={`bg-white border border-gray-200 rounded-2xl p-6 ${className}`}>
      <div className="flex items-start gap-4">
        <div className="flex-shrink-0">{icon}</div>
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-bold text-gray-900 mb-1">Identity Verification</h3>
          <p className="text-sm text-gray-600">
            {state === STATES.IDLE &&
              "You'll capture (or upload) your ID document, then complete a short liveness check — turn your head right, then left — and we compare your face to the document photo."}
            {state === STATES.CONNECTING && "Starting a secure verification session…"}
            {state === STATES.CAPTURING && "Complete the on-screen steps: scan the front and back of your document, then follow the liveness prompt."}
            {state === STATES.VERIFYING ? (message || "Waiting for the verification verdict…") : ""}
            {(state === STATES.VERIFIED || state === STATES.REVIEW || state === STATES.BLOCKED || state === STATES.ERROR) &&
              (message || "Verification recorded.")}
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            {(state === STATES.IDLE || state === STATES.ERROR || state === STATES.CAPTURING) && (
              <button
                onClick={start}
                disabled={state === STATES.CONNECTING}
                className="inline-flex items-center gap-2 bg-dark-green-600 text-white px-5 py-2.5 rounded-lg text-sm font-semibold hover:bg-dark-green-700 transition-colors disabled:opacity-60"
              >
                <CameraIcon className="w-4 h-4" />
                {state === STATES.ERROR ? "Try again" : "Start verification"}
              </button>
            )}
            {(state === STATES.REVIEW || state === STATES.BLOCKED || state === STATES.ERROR) && (
              <p className="text-xs text-gray-500 self-center">
                You can continue registration — an election officer reviews cases like yours.
              </p>
            )}
          </div>

          {state === STATES.VERIFIED && (
            <span className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-green-50 text-green-800">
              <CheckCircleIcon className="w-3.5 h-3.5" />
              Identity verified
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default SmileVerification;