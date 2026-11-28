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
          scoreThreshold: 0.45,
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
  if (yaw >= 0.15) {
    pose = 'right';
  } else if (yaw <= -0.15) {
    pose = 'left';
  } else if (Math.abs(yaw) <= 0.11) {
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

  const faceCenterX = box.x + box.width / 2;
  const faceCenterY = box.y + box.height / 2;
  const ovalCenterX = videoWidth / 2;
  const ovalCenterY = videoHeight / 2;
  const faceSizeRatio = box.width / ovalWidth;

  if (faceSizeRatio < 0.3) {
    issues.push('move_closer');
  } else if (faceSizeRatio > 0.85) {
    issues.push('move_back');
  }

  const xOffset = Math.abs(faceCenterX - ovalCenterX) / (ovalWidth / 2);
  const yOffset = Math.abs(faceCenterY - ovalCenterY) / (ovalHeight / 2);

  if (xOffset > 0.35) {
    issues.push(faceCenterX < ovalCenterX ? 'move_right' : 'move_left');
  }
  if (yOffset > 0.35) {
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
 * Extract 128-dimensional biometric face descriptor from an image.
 * Uses SSD MobileNetV1 first (better for small ID card portraits) with TinyFaceDetector fallback.
 */
export const extractFaceDescriptor = async (source, preferSsd = true) => {
  const ready = await loadFaceDetectionModels();
  if (!ready) return null;

  const element = await loadHtmlImage(source);

  if (preferSsd) {
    const hasSsd = await loadSsdModel();
    if (hasSsd) {
      try {
        const ssdDet = await faceapi
          .detectSingleFace(element, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }))
          .withFaceLandmarks()
          .withFaceDescriptor();
        if (ssdDet && ssdDet.descriptor) {
          return ssdDet.descriptor;
        }
      } catch (err) {
        console.warn('[FaceDetection] SSD descriptor extraction failed, falling back:', err.message);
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
    return tinyDet?.descriptor || null;
  } catch (err) {
    console.warn('[FaceDetection] Tiny descriptor extraction failed:', err.message);
    return null;
  }
};

/**
 * Compare the face on the National ID front photo against the live webcam selfie.
 * Returns similarity percentage, Euclidean distance, and match verdict.
 */
export const compareFaces = async (idFrontSource, selfieSource) => {
  if (!idFrontSource || !selfieSource) {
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

    const [idDescriptor, selfieDescriptor] = await Promise.all([
      extractFaceDescriptor(idFrontSource, true),
      extractFaceDescriptor(selfieSource, false),
    ]);

    if (!idDescriptor) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'no_id_face',
        message: 'Could not clearly locate the portrait photo on the ID card. Ensure the ID front photo is clear and glare-free.',
      };
    }

    if (!selfieDescriptor) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'no_selfie_face',
        message: 'Could not detect a clear face in the selfie. Please retake the selfie in good lighting.',
      };
    }

    const distance = faceapi.euclideanDistance(idDescriptor, selfieDescriptor);
    // Standard face-api Euclidean distance: <= 0.50 high confidence, <= 0.60 match, > 0.60 mismatch
    const similarity = Math.max(0, Math.min(100, Math.round((1 - Math.min(distance, 1.05) / 1.05) * 100)));
    const matched = distance <= 0.60;

    let confidenceTier = 'mismatch';
    let message = `Face mismatch (${similarity}% similarity). The selfie does not appear to match the ID portrait.`;
    if (distance <= 0.48) {
      confidenceTier = 'high';
      message = `High-confidence biometric face match (${similarity}% similarity).`;
    } else if (distance <= 0.60) {
      confidenceTier = 'verified';
      message = `Biometric face match verified (${similarity}% similarity).`;
    } else if (distance <= 0.66) {
      confidenceTier = 'review';
      message = `Borderline face match (${similarity}% similarity) — flagged for election officer review.`;
    }

    return {
      compared: true,
      matched,
      distance: Number(distance.toFixed(4)),
      similarity,
      confidenceTier,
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
  extractFaceDescriptor,
  compareFaces,
  getBrightness,
};

export default faceDetection;
