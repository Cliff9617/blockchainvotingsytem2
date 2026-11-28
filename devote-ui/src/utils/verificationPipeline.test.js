jest.mock('@vladmandic/face-api', () => ({
  nets: {
    tinyFaceDetector: { loadFromUri: jest.fn() },
    faceLandmark68Net: { loadFromUri: jest.fn() },
    faceRecognitionNet: { loadFromUri: jest.fn() },
    ssdMobilenetv1: { loadFromUri: jest.fn() },
  },
  TinyFaceDetectorOptions: class {},
  SsdMobilenetv1Options: class {},
  euclideanDistance: jest.fn(),
}));

import {
  extractKenyanIdData,
  extractBackFields,
  parseMaishaMrz,
  validateNameMatch,
  verifyKenyanIdDocument,
} from './kenyanIdOcr';
import { estimateHeadPose, checkFacePosition } from './faceDetection';
import {
  evaluateLocationConfirmation,
  mapCoordinatesToKenyanCounty,
} from '../services/locationVerificationService';

describe('Kenyan ID OCR & Name Extraction', () => {
  test('extracts multi-line FULL NAMES on 2nd Gen Kenyan ID', () => {
    const frontText = [
      'REPUBLIC OF KENYA',
      'NATIONAL IDENTITY CARD',
      'ID NUMBER: 34567890',
      'FULL NAMES',
      'AMINA HASSAN MOHAMED',
      'DATE OF BIRTH: 14.05.1994',
      'SERIAL NO: 223344556',
    ].join('\n');

    const res = verifyKenyanIdDocument({
      frontText,
      backText: 'DISTRICT OF BIRTH: MOMBASA\nHOME DISTRICT: MOMBASA',
      expectedId: '34567890',
      expectedFullName: 'Amina Hassan Mohamed',
    });

    expect(res.isValid).toBe(true);
    expect(res.idNumberMatched).toBe(true);
    expect(res.nameMatched).toBe(true);
    expect(res.extractedName).toBe('AMINA HASSAN MOHAMED');
    expect(res.extractedSurname).toBe('MOHAMED');
    expect(res.extractedGivenNames).toBe('AMINA HASSAN');
    expect(res.homeAreaAtIssue.districtOfBirth).toBe('MOMBASA');
  });

  test('extracts SURNAME + GIVEN NAMES + MRZ Line 3 on Maisha Card', () => {
    const frontText = [
      'REPUBLIC OF KENYA',
      'MAISHA CARD',
      'ID NO: 40112233',
      'SURNAME',
      'NJOROGE',
      'GIVEN NAMES',
      'JOHN KAMAU',
      'IDKEN40112233<<<<<<<<<<<<<<<<<',
      '9501015M3401015KEN<<<<<<<<<<<6',
      'NJOROGE<<JOHN<KAMAU<<<<<<<<<<<',
    ].join('\n');

    const mrz = parseMaishaMrz(frontText);
    expect(mrz.fullName).toBe('JOHN KAMAU NJOROGE');

    const data = extractKenyanIdData(frontText, '40112233');
    expect(data.fullName).toBe('JOHN KAMAU NJOROGE');

    const nameCheck = validateNameMatch('John Kamau Njoroge', frontText);
    expect(nameCheck.matched).toBe(true);
  });
});

describe('Head Pose Liveness Estimation', () => {
  const makeLandmarks = (noseX) => {
    const positions = Array.from({ length: 68 }, () => ({ x: 100, y: 100 }));
    positions[0] = { x: 40, y: 100 };   // jawLeft
    positions[16] = { x: 160, y: 100 }; // jawRight
    positions[36] = { x: 70, y: 80 };   // leftEyeOuter
    positions[45] = { x: 130, y: 80 };  // rightEyeOuter
    positions[30] = { x: noseX, y: 100 }; // noseTip
    return { landmarks: { positions }, detection: { score: 0.95 } };
  };

  test('detects center, turn_right, and turn_left poses', () => {
    expect(estimateHeadPose(makeLandmarks(100)).pose).toBe('center');
    expect(estimateHeadPose(makeLandmarks(72)).pose).toBe('right');
    expect(estimateHeadPose(makeLandmarks(128)).pose).toBe('left');
  });
});

describe('Out-of-County IP & GPS Location Verification', () => {
  test('maps Mandera coordinates to Mandera county and confirms out-of-county voter from Mombasa', () => {
    const gpsCounty = mapCoordinatesToKenyanCounty(3.9366, 41.867);
    expect(gpsCounty).toBe('Mandera');

    const evaluation = evaluateLocationConfirmation({
      selectedCounty: 'Mandera',
      idProvenance: { districtOfBirth: 'MOMBASA' },
      ipLocation: { available: true, ipCity: 'Mandera', ipRegion: 'Mandera', ipCountry: 'Kenya', ipCountryCode: 'KE', detectedCounty: 'Mandera' },
      gpsLocation: { available: true, gpsCounty: 'Mandera' },
    });

    expect(evaluation.isOutOfCounty).toBe(true);
    expect(evaluation.idProvenanceCounty).toBe('Mombasa');
    expect(evaluation.status).toBe('gps_confirmed');
    expect(evaluation.matchesSelectedCounty).toBe(true);
    expect(evaluation.flaggedForReview).toBe(false);
  });

  test('auto-flags gps_mismatch and out-of-county unconfirmed GPS', () => {
    const mismatch = evaluateLocationConfirmation({
      selectedCounty: 'Mandera',
      idProvenance: { districtOfBirth: 'MOMBASA' },
      ipLocation: { available: true, ipCity: 'Nairobi', ipCountry: 'Kenya', ipCountryCode: 'KE', detectedCounty: 'Nairobi' },
      gpsLocation: { available: true, gpsCounty: 'Nairobi', gpsTown: 'Westlands' },
    });
    expect(mismatch.status).toBe('gps_mismatch');
    expect(mismatch.flaggedForReview).toBe(true);
    expect(mismatch.flagReason).toBe('gps_mismatch');

    const unconfirmedOut = evaluateLocationConfirmation({
      selectedCounty: 'Mandera',
      idProvenance: { homeDistrict: 'MOMBASA' },
      ipLocation: { available: true, ipCity: 'Nairobi', ipCountry: 'Kenya', ipCountryCode: 'KE', detectedCounty: 'Nairobi' },
      gpsLocation: null,
    });
    expect(unconfirmedOut.isOutOfCounty).toBe(true);
    expect(unconfirmedOut.flaggedForReview).toBe(true);
    expect(unconfirmedOut.flagReason).toBe('out_of_county_unconfirmed_gps');
  });

  test('checkFacePosition scales CSS oval to 640x480 video and extractBackFields separates LOCATION vs SUB-LOCATION', () => {
    const pos = checkFacePosition(
      { detection: { box: { x: 230, y: 120, width: 180, height: 220 } } },
      640,
      480,
      192,
      240
    );
    expect(pos.isValid).toBe(true);

    const back = extractBackFields('SUB-LOCATION: NYALI\nLOCATION: KONGOWEA\nDISTRICT: MOMBASA');
    expect(back.subLocation).toBe('NYALI');
    expect(back.location).toBe('KONGOWEA');
    expect(back.homeDistrict).toBe('MOMBASA');

    const noisyBack = extractBackFields('REPUBLIC OF KENYA\nGARBLED LABEL MANDERA\n123456');
    expect(noisyBack.homeDistrict).toBe('MANDERA');
  });
});
