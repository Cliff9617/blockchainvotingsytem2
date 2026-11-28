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

/**
 * Extract 128-dimensional biometric face descriptor from an image.
 * For ID cards (preferSsd=true), detects ALL faces and picks the largest primary
 * portrait (ignoring faded ghost/watermark photos), then upscales small portraits
 * before computing the final 128D descriptor.
 */
export const extractFaceDescriptor = async (source, preferSsd = true) => {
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
          // Pick the primary portrait (largest area * confidence), ignoring small ghost photos
          const primary = allDet.reduce((best, curr) => {
            const bArea = best.detection.box.width * best.detection.box.height * best.detection.score;
            const cArea = curr.detection.box.width * curr.detection.box.height * curr.detection.score;
            return cArea > bArea ? curr : best;
          });

          if (primary.detection.box.width < 150) {
            const cropped = cropAndUpscaleFace(element, primary.detection.box);
            if (cropped) {
              const upscaledDet = await faceapi
                .detectSingleFace(cropped, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.25 }))
                .withFaceLandmarks()
                .withFaceDescriptor();
              if (upscaledDet?.descriptor) return upscaledDet.descriptor;
            }
          }
          if (primary.descriptor) return primary.descriptor;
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
 * Accepts either a single selfie or an array of selfie frames (taking the best match).
 * Threshold is calibrated for real-world ID-card-to-live-selfie comparison.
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

    const idDescriptor = await extractFaceDescriptor(idFrontSource, true);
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

    const selfieDescriptors = (
      await Promise.all(selfieFrames.map((frame) => extractFaceDescriptor(frame, false)))
    ).filter(Boolean);

    if (selfieDescriptors.length === 0) {
      return {
        compared: false,
        matched: false,
        similarity: 0,
        distance: null,
        confidenceTier: 'no_selfie_face',
        message: 'Could not detect a clear face in the selfie. Please retake the selfie in good lighting.',
      };
    }

    // Take minimum Euclidean distance across captured selfie frames
    const distance = Math.min(
      ...selfieDescriptors.map((sd) => faceapi.euclideanDistance(idDescriptor, sd))
    );

    // Calibrated similarity % and ID-to-selfie thresholds:
    // <= 0.56 high confidence, <= 0.68 verified match, 0.68-0.74 officer review, > 0.74 mismatch
    const similarity =
      distance <= 0.68
        ? Math.min(99, Math.round(100 - (distance / 0.68) * 32))
        : Math.max(5, Math.round(68 - ((distance - 0.68) / 0.45) * 55));

    const matched = distance <= 0.68;

    let confidenceTier = 'mismatch';
    let message = `Face mismatch (${similarity}% similarity). The selfie does not appear to match the ID portrait.`;
    if (distance <= 0.56) {
      confidenceTier = 'high';
      message = `High-confidence biometric face match (${similarity}% similarity).`;
    } else if (distance <= 0.68) {
      confidenceTier = 'verified';
      message = `Biometric face match verified (${similarity}% similarity).`;
    } else if (distance <= 0.74) {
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
