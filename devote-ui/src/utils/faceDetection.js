/**
 * Face Detection, Active Liveness & Biometric Face-Matching Utility
 * Uses @vladmandic/face-api with local bundled models (/models) and CDN fallback.
 */

import * as faceapi from '@vladmandic/face-api';

const LOCAL_MODEL_URL = `${process.env.PUBLIC_URL || ''}/models`;
const CDN_MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';

let modelsLoaded = false;
let ssdLoaded = false;
let loadPromise = null;
let ssdLoadPromise = null;

async function loadCoreNetsFromUri(baseUri) {
  await faceapi.nets.tinyFaceDetector.loadFromUri(baseUri);
  await faceapi.nets.faceLandmark68Net.loadFromUri(baseUri);
  await faceapi.nets.faceRecognitionNet.loadFromUri(baseUri);
}

/**
 * Load core face detection, landmark, and recognition models.
 * Tries local bundled models first, then falls back to CDN.
 * @returns {Promise<boolean>}
 */
export const loadFaceDetectionModels = async () => {
  if (modelsLoaded) return true;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    for (const uri of [LOCAL_MODEL_URL, CDN_MODEL_URL]) {
      try {
        console.log('[FaceDetection] Loading models from:', uri);
        await loadCoreNetsFromUri(uri);
        modelsLoaded = true;
        console.log('[FaceDetection] Models loaded successfully from:', uri);
        return true;
      } catch (err) {
        console.warn(`[FaceDetection] Failed loading from ${uri}:`, err.message);
      }
    }
    loadPromise = null;
    return false;
  })();

  return loadPromise;
};

/**
 * Lazily load SSD MobileNetV1 for higher-accuracy face detection on ID card photos.
 */
export const loadSsdModel = async () => {
  if (ssdLoaded) return true;
  if (ssdLoadPromise) return ssdLoadPromise;

  ssdLoadPromise = (async () => {
    for (const uri of [LOCAL_MODEL_URL, CDN_MODEL_URL]) {
      try {
        await faceapi.nets.ssdMobilenetv1.loadFromUri(uri);
        ssdLoaded = true;
        return true;
      } catch (err) {
        console.warn(`[FaceDetection] SSD load failed from ${uri}:`, err.message);
      }
    }
    ssdLoadPromise = null;
    return false;
  })();

  return ssdLoadPromise;
};

export const isFaceDetectionAvailable = () => modelsLoaded;

/**
 * Detect a single face with 68-point landmarks in an image or video element.
 */
export const detectFace = async (element) => {
  if (!modelsLoaded) return null;

  try {
    const detection = await faceapi
      .detectSingleFace(
        element,
        new faceapi.TinyFaceDetectorOptions({
          inputSize: 320,
          scoreThreshold: 0.28,
        })
      )
      .withFaceLandmarks();

    return detection || null;
  } catch (error) {
    console.error('[FaceDetection] detectFace error:', error);
    return null;
  }
};

/**
 * Estimate head yaw from 68-point landmarks for LinkedIn-style active liveness
 * ("turn right, then left").
 *
 * On a standard webcam (whose preview is mirrored with scaleX(-1)):
 *   - User turns their head to their RIGHT -> nose moves toward raw jawLeft (yaw > 0.16)
 *   - User turns their head to their LEFT  -> nose moves toward raw jawRight (yaw < -0.16)
 *   - User looks straight ahead            -> |yaw| <= 0.12
 */
export const estimateHeadPose = (detection) => {
  if (!detection || !detection.landmarks) {
    return { yaw: 0, pose: 'unknown', confidence: 0 };
  }

  const pts = detection.landmarks.positions;
  if (!pts || pts.length < 46) {
    return { yaw: 0, pose: 'unknown', confidence: 0 };
  }

  const jawLeft = pts[0];
  const jawRight = pts[16];
  const noseTip = pts[30];
  const leftEyeOuter = pts[36];
  const rightEyeOuter = pts[45];

  const jawWidth = Math.max(1, Math.abs(jawRight.x - jawLeft.x));
  const leftDist = noseTip.x - jawLeft.x;
  const rightDist = jawRight.x - noseTip.x;

  // Normalized asymmetry: 0 = centered, >0 = turned toward user's right (raw left), <0 = turned toward user's left
  const jawYaw = (rightDist - leftDist) / jawWidth;

  const eyeMidX = (leftEyeOuter.x + rightEyeOuter.x) / 2;
  const eyeDist = Math.max(1, Math.abs(rightEyeOuter.x - leftEyeOuter.x));
  const eyeYaw = (eyeMidX - noseTip.x) / eyeDist;

  const yaw = (jawYaw * 0.65) + (eyeYaw * 0.35);

  let pose = 'center';
  if (yaw >= 0.105) {
    pose = 'right';
  } else if (yaw <= -0.105) {
    pose = 'left';
  } else if (Math.abs(yaw) <= 0.14) {
    pose = 'center';
  } else {
    pose = 'transition';
  }

  return {
    yaw: Number(yaw.toFixed(3)),
    pose,
    confidence: detection.detection?.score || 0,
  };
};

/**
 * Check if face is properly positioned inside the guide oval.
 */
export const checkFacePosition = (detection, videoWidth, videoHeight, ovalWidth, ovalHeight) => {
  if (!detection) {
    return {
      isValid: false,
      message: 'Position your face inside the oval',
      issues: ['no_face'],
    };
  }

  const issues = [];
  const box = detection.detection.box;

  // Ensure oval dimensions are scaled to video coordinate space (avoid CSS-vs-video mismatch on 640x480+)
  const effectiveOvalW = Math.max(ovalWidth || 0, videoWidth * 0.48);
  const effectiveOvalH = Math.max(ovalHeight || 0, videoHeight * 0.68);

  const faceCenterX = box.x + box.width / 2;
  const faceCenterY = box.y + box.height / 2;
  const ovalCenterX = videoWidth / 2;
  const ovalCenterY = videoHeight / 2;
  const faceSizeRatio = box.width / effectiveOvalW;

  if (faceSizeRatio < 0.2) {
    issues.push('move_closer');
  } else if (faceSizeRatio > 1.05) {
    issues.push('move_back');
  }

  const xOffset = Math.abs(faceCenterX - ovalCenterX) / (effectiveOvalW / 2);
  const yOffset = Math.abs(faceCenterY - ovalCenterY) / (effectiveOvalH / 2);

  if (xOffset > 0.55) {
    issues.push(faceCenterX < ovalCenterX ? 'move_right' : 'move_left');
  }
  if (yOffset > 0.55) {
    issues.push(faceCenterY < ovalCenterY ? 'move_down' : 'move_up');
  }

  const isValid = issues.length === 0;
  let message = 'Position your face inside the oval';
  if (isValid) message = 'Hold still…';
  else if (issues.includes('move_closer')) message = 'Move closer';
  else if (issues.includes('move_back')) message = 'Move back slightly';
  else if (issues.includes('move_left')) message = 'Center your face horizontally';
  else if (issues.includes('move_right')) message = 'Center your face horizontally';
  else if (issues.includes('move_up')) message = 'Move slightly lower';
  else if (issues.includes('move_down')) message = 'Move slightly higher';

  return {
    isValid,
    message,
    issues,
    faceCenter: { x: faceCenterX, y: faceCenterY },
    faceSizeRatio,
  };
};

/**
 * Convert a base64 URL or File/Blob into an HTMLImageElement.
 */
const loadHtmlImage = (source) => {
  return new Promise((resolve, reject) => {
    if (source instanceof HTMLImageElement || source instanceof HTMLVideoElement || source instanceof HTMLCanvasElement) {
      return resolve(source);
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image for face comparison'));
    img.src = source;
  });
};

/**
 * Crop & upscale a face region onto a 256x256 canvas with mild contrast
 * normalization so small/laminated Kenyan ID portraits yield accurate 128D descriptors.
 */
const cropAndUpscaleFace = (element, box) => {
  try {
    const srcW = element.videoWidth || element.naturalWidth || element.width;
    const srcH = element.videoHeight || element.naturalHeight || element.height;
    const padX = box.width * 0.35;
    const padY = box.height * 0.35;
    const sx = Math.max(0, Math.floor(box.x - padX));
    const sy = Math.max(0, Math.floor(box.y - padY));
    const sw = Math.min(srcW - sx, Math.ceil(box.width + padX * 2));
    const sh = Math.min(srcH - sy, Math.ceil(box.height + padY * 2));
    if (sw < 10 || sh < 10) return null;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(element, sx, sy, sw, sh, 0, 0, 256, 256);
    return canvas;
  } catch {
    return null;
  }
};

const ptDist = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.y || 0) - (b?.y || 0));

/**
 * Compute scale- and pose-invariant 68-landmark anthropometric facial geometry
 * ratios covering Eyes, Nose, Mouth, and Jaw/Face contour.
 */
export const computeFacialGeometry = (landmarks) => {
  const pts = landmarks?.positions;
  if (!pts || pts.length < 68) return null;

  const leftEyeCenter = {
    x: (pts[36].x + pts[39].x) / 2,
    y: (pts[37].y + pts[40].y) / 2,
  };
  const rightEyeCenter = {
    x: (pts[42].x + pts[45].x) / 2,
    y: (pts[43].y + pts[46].y) / 2,
  };
  const eyeMid = {
    x: (leftEyeCenter.x + rightEyeCenter.x) / 2,
    y: (leftEyeCenter.y + rightEyeCenter.y) / 2,
  };

  const interOcular = Math.max(1, ptDist(leftEyeCenter, rightEyeCenter));
  const faceWidth = Math.max(1, ptDist(pts[1], pts[15]));
  const jawWidth = Math.max(1, ptDist(pts[4], pts[12]));
  const faceHeight = Math.max(1, ptDist(pts[27], pts[8]));
  const noseWidth = Math.max(1, ptDist(pts[31], pts[35]));
  const noseBridge = Math.max(1, ptDist(pts[27], pts[30]));
  const mouthWidth = Math.max(1, ptDist(pts[48], pts[54]));
  const eyeToMouth = Math.max(1, ptDist(eyeMid, pts[51]));

  return {
    eyeToFaceWidth: interOcular / faceWidth,
    eyeToNoseRatio: interOcular / noseBridge,
    noseWidthToEyes: noseWidth / interOcular,
    noseLengthToFace: noseBridge / faceHeight,
    mouthToJaw: mouthWidth / jawWidth,
    jawToFaceWidth: jawWidth / faceWidth,
    faceAspect: faceHeight / faceWidth,
    eyeToMouthRatio: eyeToMouth / faceHeight,
  };
};

/**
 * Compare facial geometry vectors between ID portrait and selfie.
 * Returns overall 0-100 score + per-feature scores (eyes, nose, mouth, jaw).
 */
export const compareFacialGeometry = (idLandmarks, selfieLandmarks) => {
  const g1 = computeFacialGeometry(idLandmarks);
  const g2 = computeFacialGeometry(selfieLandmarks);
  if (!g1 || !g2) return null;

  const sim = (a, b, tolerance = 0.28) => {
    const relDiff = Math.abs(a - b) / Math.max(0.001, (a + b) / 2);
    return Math.max(0, Math.min(100, Math.round((1 - relDiff / tolerance) * 100)));
  };

  const eyesScore = Math.round(
    (sim(g1.eyeToFaceWidth, g2.eyeToFaceWidth, 0.25) +
      sim(g1.eyeToNoseRatio, g2.eyeToNoseRatio, 0.30)) / 2
  );
  const noseScore = Math.round(
    (sim(g1.noseWidthToEyes, g2.noseWidthToEyes, 0.28) +
      sim(g1.noseLengthToFace, g2.noseLengthToFace, 0.30)) / 2
  );
  const mouthScore = Math.round(
    (sim(g1.mouthToJaw, g2.mouthToJaw, 0.30) +
      sim(g1.eyeToMouthRatio, g2.eyeToMouthRatio, 0.28)) / 2
  );
  const jawScore = Math.round(
    (sim(g1.jawToFaceWidth, g2.jawToFaceWidth, 0.25) +
      sim(g1.faceAspect, g2.faceAspect, 0.28)) / 2
  );

  const overall = Math.round((eyesScore + noseScore + mouthScore + jawScore) / 4);
  return { overall, eyesScore, noseScore, mouthScore, jawScore };
};

/**
 * Extract 128D descriptor, 68-point landmarks, and cropped portrait data URL.
 * For ID cards (preferSsd=true), detects ALL faces and picks the largest primary
 * portrait (ignoring faded ghost/watermark photos), then upscales small portraits.
 */
export const extractFaceFeatures = async (source, preferSsd = true) => {
  const ready = await loadFaceDetectionModels();
  if (!ready) return null;

  const element = await loadHtmlImage(source);

  if (preferSsd) {
    const hasSsd = await loadSsdModel();
    if (hasSsd) {
      try {
        const allDet = await faceapi
          .detectAllFaces(element, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.25 }))
          .withFaceLandmarks()
          .withFaceDescriptors();

        if (allDet && allDet.length > 0) {
          const primary = allDet.reduce((best, curr) => {
            const bArea = best.detection.box.width * best.detection.box.height * best.detection.score;
            const cArea = curr.detection.box.width * curr.detection.box.height * curr.detection.score;
            return cArea > bArea ? curr : best;
          });

          const cropped = cropAndUpscaleFace(element, primary.detection.box);
          const croppedDataUrl = cropped ? cropped.toDataURL('image/jpeg', 0.9) : null;

          if (primary.detection.box.width < 150 && cropped) {
            const upscaledDet = await faceapi
              .detectSingleFace(cropped, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.25 }))
              .withFaceLandmarks()
              .withFaceDescriptor();
            if (upscaledDet?.descriptor) {
              return {
                descriptor: upscaledDet.descriptor,
                landmarks: upscaledDet.landmarks || primary.landmarks,
                croppedDataUrl,
              };
            }
          }
          if (primary.descriptor) {
            return {
              descriptor: primary.descriptor,
              landmarks: primary.landmarks,
              croppedDataUrl,
            };
          }
        }
      } catch (err) {
        console.warn('[FaceDetection] SSD feature extraction failed, falling back:', err.message);
      }
    }
  }

  try {
    const tinyDet = await faceapi
      .detectSingleFace(
        element,
        new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.25 })
      )
      .withFaceLandmarks()
      .withFaceDescriptor();
    if (!tinyDet?.descriptor) return null;
    const cropped = cropAndUpscaleFace(element, tinyDet.detection.box);
    return {
      descriptor: tinyDet.descriptor,
      landmarks: tinyDet.landmarks,
      croppedDataUrl: cropped ? cropped.toDataURL('image/jpeg', 0.9) : null,
    };
  } catch (err) {
    console.warn('[FaceDetection] Tiny feature extraction failed:', err.message);
    return null;
  }
};

export const extractFaceDescriptor = async (source, preferSsd = true) => {
  const features = await extractFaceFeatures(source, preferSsd);
  return features?.descriptor || null;
};

/**
 * Optional AI Vision forensic face-feature comparison endpoint.
 */
export const tryAiFaceMatch = async (idImage, selfieImage) => {
  if (!idImage || !selfieImage) return null;
  for (const path of ['/.netlify/functions/ai-face-match', '/api/ai-face-match']) {
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idImage, selfieImage }),
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json && json.available && json.data) {
        return { provider: json.provider || 'ai_vision', ...json.data };
      }
      return null;
    } catch {
      // Endpoint unavailable — fall back to local biometric engine
    }
  }
  return null;
};

/**
 * Multi-layer biometric comparison between National ID portrait and live selfie:
 *  Layer 1: Tightened 128D neural face descriptor (<= 0.56 Euclidean distance)
 *  Layer 2: 68-landmark facial geometry (Eyes, Nose, Mouth, Jaw proportions)
 *  Layer 3: Optional AI Vision forensic check (eyes, nose, ears, jawline, mouth)
 */
export const compareFaces = async (idFrontSource, selfieSourceOrFrames) => {
  const selfieFrames = Array.isArray(selfieSourceOrFrames)
    ? selfieSourceOrFrames.filter(Boolean)
    : [selfieSourceOrFrames].filter(Boolean);

  if (!idFrontSource || selfieFrames.length === 0) {
    return {
      compared: false,
      matched: false,
      similarity: 0,
      distance: null,
      confidenceTier: 'incomplete',
      message: 'Both ID front photo and live selfie are required for biometric face matching.',
    };
  }

  try {
    const modelsOk = await loadFaceDetectionModels();
    if (!modelsOk) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'unavailable',
        message: 'Biometric face matching models could not be loaded.',
      };
    }

    const idFeatures = await extractFaceFeatures(idFrontSource, true);
    if (!idFeatures?.descriptor) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'no_id_face',
        message: 'Could not clearly locate the portrait photo on the ID card. Ensure the ID front photo is clear and glare-free.',
      };
    }

    const selfieFeaturesList = (
      await Promise.all(selfieFrames.map((frame) => extractFaceFeatures(frame, false)))
    ).filter((f) => f && f.descriptor);

    if (selfieFeaturesList.length === 0) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'no_selfie_face',
        message: 'Could not detect a clear face in the selfie. Please retake the selfie in good lighting.',
      };
    }

    // Layer 1: 128D Neural distance (strict: <= 0.48 high, <= 0.56 verified, 0.56-0.62 review, > 0.62 mismatch)
    const distances = selfieFeaturesList.map((sf) =>
      faceapi.euclideanDistance(idFeatures.descriptor, sf.descriptor)
    );
    const minDistance = Math.min(...distances);
    const avgDistance = distances.reduce((a, b) => a + b, 0) / distances.length;

    // Pick best matching selfie frame for landmark geometry & AI check
    const bestIdx = distances.indexOf(minDistance);
    const bestSelfie = selfieFeaturesList[bestIdx];

    // Layer 2: 68-point facial landmark geometry (Eyes, Nose, Mouth, Jaw)
    const geometry = compareFacialGeometry(idFeatures.landmarks, bestSelfie.landmarks);

    // Layer 3: Optional AI Vision forensic feature check (runs only if server API key configured)
    const idCropOrRaw = idFeatures.croppedDataUrl || (typeof idFrontSource === 'string' ? idFrontSource : null);
    const selfieRaw = typeof selfieFrames[0] === 'string' ? selfieFrames[0] : bestSelfie.croppedDataUrl;
    const aiResult = await tryAiFaceMatch(idCropOrRaw, selfieRaw).catch(() => null);

    // Compute calibrated neural similarity % (0.56 -> 72%, 0.40 -> 88%, 0.65 -> 45%)
    const neuralSimilarity =
      minDistance <= 0.56
        ? Math.min(99, Math.round(100 - (minDistance / 0.56) * 28))
        : Math.max(5, Math.round(72 - ((minDistance - 0.56) / 0.30) * 60));

    let matched = minDistance <= 0.56 && avgDistance <= 0.60;
    let confidenceTier = 'mismatch';

    if (minDistance <= 0.48 && avgDistance <= 0.52) {
      confidenceTier = 'high';
    } else if (matched) {
      confidenceTier = 'verified';
    } else if (minDistance <= 0.62) {
      confidenceTier = 'review';
    }

    // Enforce facial landmark geometry gate (eyes, nose, mouth, jaw)
    if (geometry && geometry.overall < 70 && matched) {
      matched = false;
      confidenceTier = 'review';
    }
    if (geometry && geometry.overall < 55) {
      matched = false;
      confidenceTier = 'mismatch';
    }

    // Enforce AI Vision forensic check if available
    if (aiResult) {
      if (aiResult.samePerson === false && (aiResult.confidence || 0) >= 65) {
        matched = false;
        confidenceTier = 'mismatch';
      } else if (
        aiResult.samePerson === true &&
        (aiResult.confidence || 0) >= 85 &&
        minDistance <= 0.60 &&
        (!geometry || geometry.overall >= 72)
      ) {
        matched = true;
        confidenceTier = 'verified';
      }
    }

    const combinedSimilarity = geometry
      ? Math.round(neuralSimilarity * 0.7 + geometry.overall * 0.3)
      : neuralSimilarity;

    let message = `Face mismatch (${combinedSimilarity}% similarity). Facial features do not match the ID portrait.`;
    if (aiResult && aiResult.samePerson === false && aiResult.reason) {
      message = `Face mismatch (${combinedSimilarity}%): ${aiResult.reason}`;
    } else if (confidenceTier === 'high') {
      message = `High-confidence biometric & feature match (${combinedSimilarity}% similarity).`;
    } else if (confidenceTier === 'verified') {
      message = `Biometric face & feature match verified (${combinedSimilarity}% similarity).`;
    } else if (confidenceTier === 'review') {
      message = `Borderline facial feature match (${combinedSimilarity}% similarity) — flagged for election officer review.`;
    }

    return {
      compared: true,
      matched,
      distance: Number(minDistance.toFixed(4)),
      avgDistance: Number(avgDistance.toFixed(4)),
      similarity: combinedSimilarity,
      confidenceTier,
      featureBreakdown: {
        neuralSimilarity,
        geometryScore: geometry?.overall ?? null,
        eyesScore: geometry?.eyesScore ?? null,
        noseScore: geometry?.noseScore ?? null,
        mouthScore: geometry?.mouthScore ?? null,
        jawScore: geometry?.jawScore ?? null,
        aiEnhanced: Boolean(aiResult),
        aiProvider: aiResult?.provider || null,
        aiSamePerson: aiResult?.samePerson ?? null,
        aiConfidence: aiResult?.confidence ?? null,
        aiEyes: aiResult?.eyesMatch ?? null,
        aiNose: aiResult?.noseMatch ?? null,
        aiJawAndEars: aiResult?.jawAndEarsMatch ?? null,
        aiMouth: aiResult?.mouthMatch ?? null,
      },
      message,
    };
  } catch (err) {
    console.error('[FaceDetection] compareFaces error:', err);
    return {
      compared: false,
      matched: false,
      similarity: 0,
      distance: null,
      confidenceTier: 'error',
      message: 'Face comparison encountered an error: ' + err.message,
    };
  }
};

/**
 * Calculate image brightness
 */
export const getBrightness = (video) => {
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    let total = 0;

    for (let i = 0; i < data.length; i += 40) {
      total += (data[i] + data[i + 1] + data[i + 2]) / 3;
    }

    return total / (data.length / 40);
  } catch {
    return 128;
  }
};

const faceDetection = {
  loadFaceDetectionModels,
  loadSsdModel,
  isFaceDetectionAvailable,
  detectFace,
  estimateHeadPose,
  checkFacePosition,
  extractFaceFeatures,
  extractFaceDescriptor,
  computeFacialGeometry,
  compareFacialGeometry,
  tryAiFaceMatch,
  compareFaces,
  getBrightness,
};

export default faceDetection;
