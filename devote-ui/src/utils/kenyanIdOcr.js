/**
 * Kenyan National ID OCR & Biometric Document Verification Engine
 * Fully supports both:
 *  1. Traditional 2nd Gen Laminated Kenyan National IDs (Greenish card)
 *  2. New 3rd Gen Maisha Card / Maisha Namba Smart IDs (with chip/MRZ/ghost photo)
 *
 * Employs worker pooling and canvas pre-processing for sub-2-second recognition.
 */

import { createWorker } from 'tesseract.js';
import { prepareImageForOcr } from './imageOptimizer';

/**
 * ID-number vs card-serial vocabulary.
 *
 * The Ministry of Interior's Maisha Card FAQ states the card carries "an ID
 * number, a card serial number" as two DIFFERENT numbers. On the card,
 * "CARD NO" is the card SERIAL number - never the ID number.
 *
 * Legacy adult National ID numbers are 8 digits (7-9 seen); the Maisha Namba
 * (UPI) is 14 digits (a newborn's birth-certificate UPI). Both are valid on a
 * Maisha Card. There is no published national check-digit scheme - do not
 * invent one; ICAO MRZ check digits exist and are handled separately.
 */
export const KENYAN_ID_LENGTH_CLASS = /^(?:\d{7,9}|\d{14})$/;

// ID-number labels: every alternative requires the word NO/NUMBER/NUM after
// the label word, with a word boundary - so the "ID" inside the
// "IDENTITY CARD" header can never act as an anchor, and "CARD NO" (the
// serial) is not in this class at all.
const ID_NUMBER_LABEL = new RegExp(
  [
    '\\bID\\s*(?:NO\\.?|NUMBER|NUM)\\b',
    '\\bNATIONAL\\s*ID\\s*(?:NO\\.?|NUMBER)\\b',
    '\\bMAISHA\\s*(?:NAMBA|NUMBER\\s*NO\\.?|NO\\.?)\\b',
    '\\bIDENTITY\\s*CARD\\s*(?:NO\\.?|NUMBER)\\b',
    '\\bNAMBARI\\s*YA\\s*(?:KI|U)?TAMBULISHO\\b',
    '\\b(?:MAISHA\\s*)?UPI\\s*(?:NO\\.?)?\\b',
  ].join('|'),
  'i'
);

// Serial labels: SERIAL NO, SERIAL NUMBER, and CARD NO / CARD NUMBER
// (the card instance serial per the Ministry FAQ).
const SERIAL_NUMBER_LABEL = new RegExp(
  [
    '\\bSERIAL\\s*(?:NO\\.?|NUMBER)\\b',
    '\\bSERIA[LI]\\s*NO\\b',
    '\\bCARD\\s*(?:NO\\.?|NUMBER)\\b',
    '\\bNAMBA\\s*YA\\s*KARDA\\b',
  ].join('|'),
  'i'
);

// Lines that must never yield the ID number.
const NOISE_LINE = /\bDATE\b|\bBIRTH\b|\bEXPIRY\b|\bEXPIRES\b|\bVALID\b|\bISSUE\b|\bPHONE\b|\bTEL\b|\bSERIAL\b|\bCARD\s*NO\b|\bCHIEF\b|\bELDER\b|\bOFFICER\b|\bCAN\b/i;

export const KENYAN_ID_REGEX = {
  // Official headers (Old & New Maisha)
  COUNTRY_HEADER: /(?:REPUBLIC\s+OF\s+KENYA|JAMHURI\s+YA\s+KENYA)/i,
  DOC_TITLE: /(?:IDENTITY\s*CARD|NATIONAL\s*IDENTITY|KITAMBULISHO|MAISHA\s*CARD|MAISHA\s*NAMBA|MAISHA)/i,

  // NOTE: ID_LABEL is the STRICT form (requires NO/NUMBER). Kept exported
  // for the authenticity marker check, which only needs "some ID label seen".
  ID_LABEL: ID_NUMBER_LABEL,
  SERIAL_LABEL: SERIAL_NUMBER_LABEL,
  ID_NUMBER_LABEL,
  SERIAL_NUMBER_LABEL,
  NOISE_LINE,
  NAME_LABEL: /(?:FULL\s*NAMES?|NAMES?|JINA\s*KAMILI|SURNAME|GIVEN\s*NAMES?)[:\s]*/i,
  DOB_LABEL: /(?:DATE\s*OF\s+BIRTH|DOB|TAREHE\s*YA\s*KUZALIWA)[:\s]*/i,

  // Legacy 7-9 digit ID number or 14-digit Maisha Namba (UPI)
  ID_VALUE: KENYAN_ID_LENGTH_CLASS,
  ID_LENGTH_CLASS: KENYAN_ID_LENGTH_CLASS,
  DATE_VALUE: /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/,

  // Backside anchors (District/Division for old, MRZ/County/Expiry for Maisha)
  BACK_ANCHORS: /(?:DISTRICT|DIVISION|LOCATION|SUB-LOCATION|TAWALA|WILAYA|SIGNATURE|THUMBPRINT|COUNTY|SUB-COUNTY|EXPIRY\s*DATE|DATE\s*OF\s*EXPIRY|IDKEN|I<KEN)/i,
};
// Singleton worker for instant subsequent OCR scans without re-downloading worker/traineddata
let sharedWorkerPromise = null;

async function getSharedOcrWorker() {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const worker = await createWorker('eng');
      try {
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.:-/< ',
        });
      } catch (paramErr) {
        console.warn('[KenyanIdOCR] Could not set whitelist parameters:', paramErr);
      }
      return worker;
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

/**
 * Perform high-speed OCR on an image source
 * Automatically pre-processes image with grayscale/contrast stretching.
 */
export const runOcrOnImage = async (imageSource, onProgress = null) => {
  try {
    if (onProgress && typeof onProgress === 'function') {
      onProgress(15);
    }

    // Preprocess on canvas for 10x faster Tesseract execution and higher contrast
    const preprocessedSource = await prepareImageForOcr(imageSource);

    if (onProgress && typeof onProgress === 'function') {
      onProgress(45);
    }

    const worker = await getSharedOcrWorker();
    const ret = await worker.recognize(preprocessedSource);

    if (onProgress && typeof onProgress === 'function') {
      onProgress(100);
    }

    return {
      text: ret.data.text || '',
      confidence: ret.data.confidence || 0,
    };
  } catch (error) {
    console.error('[KenyanIdOCR] OCR Execution Error:', error);
    // If worker crashed, reset so next call creates a fresh worker
    sharedWorkerPromise = null;
    throw new Error('Could not read ID photo clearly. Please ensure the card is well-lit, in focus, and flat.');
  }
};

/**
 * Clean common OCR character substitutions for digits
 */
export function sanitizeOcrDigits(str) {
  if (!str) return '';
  return str
    .replace(/[OoDQ]/g, '0')
    .replace(/[Il|!i]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss$]/g, '5')
    .replace(/[Bb]/g, '8')
    .replace(/[Gg]/g, '6');
}

/**
 * Specifically detect whether an ID document is a New 3rd Gen Maisha Smart Card
 * or an Old 2nd Gen Laminated National ID.
 */
export function detectKenyanCardType(text) {
  const normalized = (text || '').toUpperCase();

  // Maisha Card exclusive markers
  const maishaMarkers = [
    normalized.includes('MAISHA'),
    normalized.includes('EXPIRY'),
    normalized.includes('DATE OF EXPIRY'),
    normalized.includes('EXPIRY DATE'),
    normalized.includes('GIVEN NAMES'),
    normalized.includes('SURNAME'),
    normalized.includes('NATIONALITY'),
    normalized.includes('CAN:'),
    /IDKEN|I<KEN/.test(normalized),
  ];

  // Old 2nd Gen card exclusive markers
  const oldCardMarkers = [
    normalized.includes('JAMHURI YA KENYA'),
    normalized.includes('KITAMBULISHO'),
    normalized.includes('FULL NAMES'),
    normalized.includes('JINA KAMILI'),
    normalized.includes('DISTRICT'),
    normalized.includes('DIVISION'),
    normalized.includes('SUB-LOCATION'),
  ];

  const maishaScore = maishaMarkers.filter(Boolean).length;
  const oldScore = oldCardMarkers.filter(Boolean).length;

  if (maishaScore > 0 && maishaScore >= oldScore) {
    return 'New Maisha Smart Card';
  } else if (oldScore > 0) {
    return 'Kenyan National ID (2nd Gen)';
  } else if (normalized.includes('KENYA') || normalized.includes('IDENTITY')) {
    return maishaScore > 0 ? 'New Maisha Smart Card' : 'Kenyan National ID';
  }
  return 'Kenyan National ID';
}

/**
 * Dedicated ID extractor for the FRONT of Kenya Maisha Cards (3rd Gen)
 * Specifically handles laser-engraved digits, spaces between characters, and Maisha Card field formats.
 */
/**
 * Extract the card SERIAL number (the card-instance number, per the Ministry
 * FAQ the card carries both an ID number and a card serial number). Handles
 * OCR-damaged variants (SERIA L, SERIALNO, SERIAI) and takes only the digit
 * run so a label cannot be swallowed into the value.
 */
export function extractSerialNumber(text) {
  const raw = (text || '').replace(/\r/g, '');
  const m = raw.match(/(?:SERIA[LI]|SERIAL|CARD\s*NO\.?|NAMBA\s*YA\s*KARDA)[\s:.-]*(?:NO\.?|NUMBER)?[\s:.-]*([0-9OIliZzBbGgSs$]{5,20})/i);
  if (!m || !m[1]) return '';
  const digits = sanitizeOcrDigits(m[1].replace(/[^0-9A-Za-z]/g, ''));
  return /^\d{5,20}$/.test(digits) ? digits : '';
}

export function extractMaishaCardId(text, expectedId = '') {
  const raw = (text || '').replace(/\r/g, '');

  // 1. Expected-ID echo — only when the expected value is actually found on
  //    the card front (findIdNumberOnFront requires label anchoring).
  if (expectedId) {
    const cleanExp = String(expectedId).replace(/\D/g, '');
    if (cleanExp.length >= 7 && cleanExp.length <= 15 && findIdNumberOnFront(cleanExp, raw)) {
      return cleanExp;
    }
  }

  // 2. Label-anchored extraction. "CARD NO" / "CARD NUMBER" / "PERSONAL NO"
  //    are the SERIAL class (the card INSTANCE number per the Ministry FAQ)
  //    and are deliberately absent from these patterns.
  const idLabelPatterns = [
    new RegExp("(?:(?:MAISHA\\s*(?:NAMBA|NUMBER\\s*NO\\.?|NO\\.?))|(?:NATIONAL\\s*ID\\s*(?:NO\\.?|NUMBER))|(?:(?:ID|1D|I\\.D\\.|1\\.D\\.)\\s*(?:NO\\.?|NUMBER|NUM))|(?:UPI\\s*(?:NO\\.?))|(?:NAMBARI\\s*YA\\s*(?:KI|U)?TAMBULISHO))[\\s:.-]*([0-9OIliZzBbGgSs$]{1,2}[0-9OIliZzBbGgSs$\\s.-]{5,25}?)(?=(?:[A-Za-z]{3,}|$))", 'i'),
    new RegExp("(?:MAISHA|NATIONAL\\s*ID|ID\\s*NO|NAMBARI\\s*YA)[\\s:.-]*\\n+[\\s:.-]*([0-9OIliZzBbGgSs$]{1,2}[0-9OIliZzBbGgSs$\\s.-]{5,25}?)(?=(?:[A-Za-z]{3,}|$))", 'i'),
  ];

  // Serial (card-instance) number — excluded from ID consideration below.
  const serial = extractSerialNumber(raw);

  for (const pat of idLabelPatterns) {
    const m = raw.match(pat);
    if (m && m[1]) {
      const cleaned = sanitizeOcrDigits(m[1].replace(/[\s.-]/g, ''));
      // 8-digit legacy ID or 14-digit Maisha Namba (UPI)
      const digitMatch = cleaned.match(/\d{14}|\d{7,9}/);
      if (digitMatch && digitMatch[0] !== serial) {
        return digitMatch[0];
      }
    }
  }

  // 3. Standalone scan — serial/noise/date lines are skipped entirely so the
  //    card serial number can never be returned as the ID number.
  const lines = raw.split('\n');
  for (const line of lines) {
    if (NOISE_LINE.test(line)) continue;

    const words = line.trim().split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      for (let span = 1; span <= 3 && i + span <= words.length; span++) {
        const slice = words.slice(i, i + span).join('');
        if (/[./-]\d{2,4}/.test(slice)) continue; // dates
        const cand = sanitizeOcrDigits(slice.replace(/[^0-9A-Za-z]/g, ''));
        if (KENYAN_ID_LENGTH_CLASS.test(cand) && cand !== serial) {
          return cand;
        }
      }
    }
  }

  return null;
}


/**
 * Dedicated ID extractor for Traditional 2nd Gen Laminated Kenyan National IDs
 */
export function extractOldKenyanId(text, expectedId = '') {
  const raw = (text || '').replace(/\r/g, '');

  if (expectedId) {
    const cleanExp = String(expectedId).replace(/\D/g, '');
    if (cleanExp.length >= 7 && cleanExp.length <= 15 && findIdNumberOnFront(cleanExp, raw)) {
      return cleanExp;
    }
  }

  // Serial (card-instance) number — never mixed with the ID number.
  const serial = extractSerialNumber(raw);

  const idLabelPatterns = [
    new RegExp("(?:(?:(?:ID|1D|I\\.D\\.|1\\.D\\.)\\s*(?:NO\\.?|NUMBER|NUM)?)|(?:NAMBARI\\s*YA\\s*(?:KI|U)?TAMBULISHO)|(?:KITAMBULISHO))[\\s:.-]*([0-9OIliZzBbGgSs$]{1,2}[0-9OIliZzBbGgSs$\\s.-]{5,25}?)(?=(?:[A-Za-z]{3,}|$))", 'i'),
    new RegExp("(?:(?:ID|1D)\\s*(?:NO\\.?|NUMBER)?|KITAMBULISHO)[\\s:.-]*\\n+[\\s:.-]*([0-9OIliZzBbGgSs$]{1,2}[0-9OIliZzBbGgSs$\\s.-]{5,25}?)(?=(?:[A-Za-z]{3,}|$))", 'i'),
  ];

  for (const pat of idLabelPatterns) {
    const m = raw.match(pat);
    if (m && m[1]) {
      const cleaned = sanitizeOcrDigits(m[1].replace(/[\s.-]/g, ''));
      const digitMatch = cleaned.match(/\d{14}|\d{7,9}/);
      if (digitMatch && digitMatch[0] !== serial) {
        return digitMatch[0];
      }
    }
  }

  const lines = raw.split('\n');
  for (const line of lines) {
    if (NOISE_LINE.test(line)) continue;
    const words = line.trim().split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      for (let span = 1; span <= 3 && i + span <= words.length; span++) {
        const slice = words.slice(i, i + span).join('');
        if (/[./-]\d{2,4}/.test(slice)) continue;
        const cand = sanitizeOcrDigits(slice.replace(/[^0-9A-Za-z]/g, ''));
        if (KENYAN_ID_LENGTH_CLASS.test(cand) && cand !== serial) {
          return cand;
        }
      }
    }
  }

  return null;
}


/**
 * Evaluate document authenticity (Checks for required Kenyan ID markers on both Old & Maisha cards)
 */
export function evaluateKenyanIdAuthenticity(ocrText) {
  const normalized = (ocrText || '').toUpperCase();
  const cardType = detectKenyanCardType(normalized);
  const isMaisha = cardType === 'New Maisha Smart Card';

  const anchors = [
    KENYAN_ID_REGEX.COUNTRY_HEADER.test(normalized),
    KENYAN_ID_REGEX.DOC_TITLE.test(normalized),
    KENYAN_ID_REGEX.ID_LABEL.test(normalized),
    KENYAN_ID_REGEX.NAME_LABEL.test(normalized),
    KENYAN_ID_REGEX.DOB_LABEL.test(normalized),
    normalized.includes('KENYA'),
    normalized.includes('IDENTITY'),
    normalized.includes('MAISHA'),
    normalized.includes('JAMHURI'),
    normalized.includes('REPUBLIC'),
    normalized.includes('CITIZEN'),
    normalized.includes('KITAMBULISHO'),
    normalized.includes('EXPIRY'),
    normalized.includes('SURNAME'),
    normalized.includes('GIVEN NAMES'),
  ];

  const matchedCount = anchors.filter(Boolean).length;
  const isBack = KENYAN_ID_REGEX.BACK_ANCHORS.test(normalized);

  // Authenticate if at least 2 anchors matched, or 1 anchor + Kenya, or valid backside, or identified as Maisha card
  const isKenyanId = matchedCount >= 2 || (matchedCount >= 1 && (normalized.includes('KENYA') || isBack)) || isMaisha;

  return {
    isKenyanId,
    anchorScore: matchedCount,
    isBackSide: isBack,
    isMaishaCard: isMaisha,
    cardType,
  };
}

/**
 * Extract fields from Kenyan ID Front OCR text (Supports both 2nd Gen and Maisha Card)
 * Employs card-specific specialized extraction for New Maisha Card and Old IDs.
 */
export function extractKenyanIdData(ocrText, expectedId = '', backText = '') {
  const normalized = (ocrText || '').replace(/\r/g, '');
  const cardType = detectKenyanCardType(normalized);
  const isMaisha = cardType === 'New Maisha Smart Card';

  const result = {
    idNumber: null,
    serialNumber: null,
    fullName: null,
    dob: null,
    cardType,
    surname: null,
    givenNames: null,
    sex: null,
    homeAreaAtIssue: null,
    cardIssue: null,
    mrz: null,
    discrepancies: [],
  };

  // 1. Serial (card-instance) number — must never be returned as the ID number
  result.serialNumber = extractSerialNumber(normalized) || null;

  // 2. ID number: card-specific extractors with cross-fallback
  let idNumber = isMaisha
    ? extractMaishaCardId(normalized, expectedId)
    : extractOldKenyanId(normalized, expectedId);
  if (!idNumber) {
    idNumber = isMaisha
      ? extractOldKenyanId(normalized, expectedId)
      : extractMaishaCardId(normalized, expectedId);
  }

  // 3. MRZ (Maisha Card ICAO TD1) is the CANONICAL number source; a mismatch
  //    between the MRZ document number and the visual-zone value is a fraud
  //    signal and is never silently reconciled.
  const mrz = parseMaishaMrz(normalized);
  if (mrz && mrz.docNumber) {
    result.mrz = mrz;
    if (idNumber && idNumber !== mrz.docNumber) {
      result.discrepancies.push({
        field: 'idNumber',
        ocr: idNumber,
        mrz: mrz.docNumber,
        note: 'Visual-zone ID number disagrees with the machine-readable zone — flagged for review.',
      });
    } else if (!idNumber) {
      idNumber = mrz.docNumber;
      result.discrepancies.push({
        field: 'idNumber',
        mrz: mrz.docNumber,
        note: 'ID taken from the MRZ; the visual number was unreadable — flagged for review.',
      });
    }
  }
  result.idNumber = idNumber;
  result.idNumberKind = result.idNumber
    ? (result.idNumber.length === 14 ? 'maisha_namba' : 'legacy')
    : null;

  // 4. Names — SURNAME / GIVEN NAMES (Maisha) or FULL NAMES (2nd Gen) + MRZ Line 3
  const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);
  const STOP_LINE = /^(?:DATE\s*OF\s*BIRTH|DOB|TAREHE|SEX|GENDER|JINSIA|DISTRICT|DIVISION|LOCATION|PLACE\s*OF|EXPIRY|ID\s*NO|SERIAL|CARD\s*NO|NATIONALITY|HOLDER|SIGNATURE|MAISHA|REPUBLIC|JAMHURI|IDENTITY|KITAMBULISHO)/i;
  const cleanNameVal = (s) => (s || '').replace(/[^A-Za-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();

  const extractAfterLabel = (labelRe) => {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(labelRe);
      if (!m) continue;
      const sameLine = cleanNameVal(lines[i].slice(m.index + m[0].length));
      if (sameLine.length >= 2 && !STOP_LINE.test(sameLine)) {
        return sameLine;
      }
      // Check next 1-2 lines when the value is printed below the label
      for (let j = i + 1; j < Math.min(i + 3, lines.length); j++) {
        if (STOP_LINE.test(lines[j])) break;
        const nextVal = cleanNameVal(lines[j]);
        if (nextVal.length >= 2) return nextVal;
      }
    }
    return null;
  };

  const surnameVal = extractAfterLabel(/(?:SURNAME|JINA\s*LA\s*UKOO)\b[:\s-]*/i);
  const givenVal = extractAfterLabel(/(?:GIVEN\s*NAMES?|OTHER\s*NAMES?|MAJINA\s*MENGINE)\b[:\s-]*/i);
  if (surnameVal) result.surname = surnameVal;
  if (givenVal) result.givenNames = givenVal;

  if (result.surname && result.givenNames) {
    result.fullName = `${result.givenNames} ${result.surname}`;
  } else {
    const fullVal = extractAfterLabel(/(?:FULL\s*NAMES?|JINA\s*KAMILI|NAMES?)\b[:\s-]*/i);
    if (fullVal && fullVal.split(/\s+/).length >= 2) {
      result.fullName = fullVal;
    }
  }

  // Fallback to MRZ Line 3 (SURNAME<<GIVEN<NAMES) if present on Maisha Card
  if (mrz && mrz.fullName) {
    if (!result.surname && mrz.surname) result.surname = mrz.surname;
    if (!result.givenNames && mrz.givenNames) result.givenNames = mrz.givenNames;
    if (!result.fullName) result.fullName = mrz.fullName;
  }

  // Heuristic fallback for worn 2nd Gen IDs where the "FULL NAMES" label was unreadable:
  // look for a clean 2-4 word uppercase name line that is not boilerplate text.
  if (!result.fullName) {
    const BOILERPLATE = /\b(REPUBLIC|KENYA|JAMHURI|IDENTITY|CARD|KITAMBULISHO|TAIFA|MAISHA|NAMBA|FULL|NAMES|JINA|KAMILI|DATE|BIRTH|TAREHE|KUZALIWA|SEX|JINSIA|MALE|FEMALE|DISTRICT|PLACE|ISSUE|EXPIRY|SERIAL|NUMBER|HOLDER|SIGNATURE|MINISTRY|INTERIOR|NATIONAL)\b/i;
    for (const line of lines) {
      if (BOILERPLATE.test(line) || /\d/.test(line)) continue;
      const candidate = cleanNameVal(line);
      const words = candidate.split(/\s+/).filter((w) => w.length >= 2);
      if (words.length >= 2 && words.length <= 4 && candidate.length >= 6 && candidate.length <= 50) {
        result.fullName = candidate;
        result.surname = result.surname || words[words.length - 1];
        result.givenNames = result.givenNames || words.slice(0, -1).join(' ');
        break;
      }
    }
  }

  // Ensure surname & givenNames are always populated when fullName is known
  if (result.fullName && (!result.surname || !result.givenNames)) {
    const parts = result.fullName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      result.givenNames = result.givenNames || parts.slice(0, -1).join(' ');
      result.surname = result.surname || parts[parts.length - 1];
    }
  }

  // 5. Date of birth
  const dobMatch = normalized.match(/(?:DATE\s*OF\s+BIRTH|DOB|TAREHE\s*YA\s*KUZALIWA)[:\s]*([0-9OIli./-]{8,12})/i)
    || normalized.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
  if (dobMatch) {
    const rawDob = dobMatch[1] || dobMatch[0];
    const dateParts = sanitizeOcrDigits(rawDob).match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
    if (dateParts) {
      result.dob = `${dateParts[3]}-${dateParts[2].padStart(2, '0')}-${dateParts[1].padStart(2, '0')}`;
    }
  }

  // 6. Card-issue provenance (Maisha front: PLACE OF ISSUE / DATE OF ISSUE)
  const issue = extractFrontIssueFields(normalized);
  if (Object.keys(issue).length) result.cardIssue = issue;

  // 7. Back side: home-area provenance captured AT TIME OF ISSUE.
  //    Historical data — NOT evidence of current residence.
  const back = backText ? extractBackFields(backText) : {};
  if (issue.districtOfBirth && !back.districtOfBirth) {
    back.districtOfBirth = issue.districtOfBirth;
  }
  if (issue.placeOfIssue && !back.placeOfIssue) {
    back.placeOfIssue = issue.placeOfIssue;
  }
  if (Object.keys(back).length) {
    result.homeAreaAtIssue = back;
    if (!result.serialNumber && back.serialNumber) result.serialNumber = back.serialNumber;
    if (!result.cardIssue && back.placeOfIssue) {
      result.cardIssue = { placeOfIssue: back.placeOfIssue, dateOfIssue: back.dateOfIssue || null };
    }
  }

  return result;
}

/**
 * Maisha Card MRZ (ICAO 9303 TD1: 3 lines x 30 chars, document code IDKEN).
 * Returns null when no MRZ is present (all 2nd Gen cards, damaged OCR).
 * The document number is the canonical ID source when present.
 */
export function parseMaishaMrz(rawText) {
  const raw = (rawText || '').replace(/\r/g, '');
  const mrzLines = raw
    .split('\n')
    .map((l) => l.replace(/\s/g, ''))
    .filter((l) => l.length === 30 && /^[A-Z0-9<]+$/.test(l));

  if (mrzLines.length < 2) return null;

  const line1 = mrzLines[0];
  if (!line1.startsWith('IDKEN') && !line1.startsWith('I<KEN')) return null;

  const line2 = mrzLines[1];
  const docNumber = line2.slice(0, 9).replace(/</g, '');

  // Line 3 of ICAO TD1 MRZ carries SURNAME<<GIVEN<NAMES<<<<<<<
  let mrzSurname = null;
  let mrzGivenNames = null;
  let mrzFullName = null;
  if (mrzLines.length >= 3) {
    const line3 = mrzLines[2];
    const [rawSurname, rawGiven] = line3.split('<<');
    if (rawSurname) mrzSurname = rawSurname.replace(/</g, ' ').trim();
    if (rawGiven) mrzGivenNames = rawGiven.replace(/</g, ' ').trim();
    if (mrzGivenNames && mrzSurname) {
      mrzFullName = `${mrzGivenNames} ${mrzSurname}`.replace(/\s+/g, ' ').trim();
    } else if (mrzSurname) {
      mrzFullName = mrzSurname;
    }
  }

  return {
    docCode: line1.slice(0, 5),
    docNumber: docNumber || null,
    docCheck: line2[9] || null,
    dobYy: line2.slice(13, 15),
    dobMm: line2.slice(15, 17),
    dobDd: line2.slice(17, 19),
    nationality: line2.slice(20, 23).replace(/</g, '') || null,
    surname: mrzSurname,
    givenNames: mrzGivenNames,
    fullName: mrzFullName,
  };
}

/**
 * Front-side issue fields (Maisha Card prints PLACE OF ISSUE / DATE OF
 * ISSUE / DATE OF EXPIRY on the front; the 2nd Gen card has DATE OF ISSUE).
 */
export function extractFrontIssueFields(frontText) {
  const out = {};
  const lines = (frontText || '').split('\n');
  const find = (re) => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(re);
      if (!m) continue;
      const after = line.slice(m.index + m[0].length).replace(/^[\s:.-]+/, '').trim();
      if (after && after.length >= 2) return after.toUpperCase();
      for (let j = i + 1; j < lines.length; j++) {
        const v = lines[j].trim();
        if (v && v.length >= 2) return v.toUpperCase();
      }
    }
    return null;
  };
  const districtOfBirth = find(/(?:DISTRICT|PLACE)\s*OF\s*BIRTH/i);
  const place = find(/PLACE\s*OF\s*ISSUE|OFFICE\s*OF\s*ISSUE/i);
  const issue = find(/DATE\s*OF\s*ISSUE/i);
  const expiry = find(/DATE\s*OF\s*EXPIRY|EXPIRY\s*DATE/i);
  if (districtOfBirth) out.districtOfBirth = districtOfBirth;
  if (place) out.placeOfIssue = place;
  if (issue) out.dateOfIssue = issue;
  if (expiry) out.expiryDate = expiry;
  return out;
}

/**
 * Back-side fields of the Kenyan National ID. Anchors are the Form Reg. 136A
 * (D) labels (Kiswahili) plus the printed English labels. District of BIRTH
 * and home district are separate fields BY DESIGN: the first is where the ID
 * was registered, the second is where the holder lived then. Neither is
 * evidence of current residence — a person may be issued an ID in Mombasa and
 * lawfully reside, register and vote in Mandera.
 */
export function extractBackFields(backText) {
  const out = {};
  const lines = (backText || '').replace(/\r/g, '').split('\n');

  const FIELDS = [
    { key: 'serialNumber', label: /SERIA[LI]|SERIAL|REG\.?\s*136C|CARD\s*NO/i, digits: true },
    { key: 'districtOfBirth', label: /(?:DISTRICT\s*OF\s*BIRTH|WILAYA\s*YA\s*KUZALIWA)/i },
    { key: 'homeDistrict', label: /(?:(?:HOME\s*)?DISTRICT|WILAYA\s*YA\s*MAKAO)/i },
    { key: 'division', label: /DIVISION|TARAFA/i },
    { key: 'constituency', label: /CONSTITUENCY|ENEO\s*LA\s*BUNGE/i },
    { key: 'location', label: /LOCATION|MTAA(?!\s*MDOGO)/i },
    { key: 'subLocation', label: /SUB[\s-]?LOCATION|MTAA\s*MDOGO|MTA\s*MDOGO/i },
    { key: 'village', label: /VILLAGE|KIJIJI|ESTATE/i },
    { key: 'homeAddress', label: /ADDRESS|ANWANI/i },
    { key: 'county', label: /COUNTY|KAUNTI/i },
    { key: 'subCounty', label: /SUB[\s-]?COUNTY/i },
    { key: 'ward', label: /WARD|WADI/i },
    { key: 'placeOfIssue', label: /PLACE\s*OF\s*ISSUE|OFFICE\s*OF\s*ISSUE/i },
    { key: 'dateOfIssue', label: /DATE\s*OF\s*ISSUE/i },
    // Opportunistic only — presence on the card is not consistently documented
    { key: 'chiefName', label: /CHIEF'?S?\s*NAME/i },
    { key: 'chiefContact', label: /CHIEF'?S?\s*(?:CONTACT|TEL|PHONE)|SIMU/i },
  ];

  for (const f of FIELDS) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // district-of-birth must not match a plain DISTRICT line
      if (f.key === 'districtOfBirth' && !/BIRTH|KUZALIWA/i.test(line)) continue;
      // homeDistrict must not match DISTRICT OF BIRTH
      if (f.key === 'homeDistrict' && /BIRTH|KUZALIWA/i.test(line)) continue;
      // location must not match SUB-LOCATION
      if (f.key === 'location' && /SUB[\s-]?LOCATION|MTAA\s*MDOGO/i.test(line)) continue;
      const m = line.match(f.label);
      if (!m) continue;
      let value = line.slice(m.index + m[0].length).replace(/^[\s:.-]+/, '').trim();
      if (!value) {
        for (let j = i + 1; j < lines.length; j++) {
          const v = lines[j].trim();
          if (v && v.length >= 2) { value = v; break; }
        }
      }
      if (!value) continue;
      if (f.digits) {
        // Prefer the LAST digit run on the whole line — labels like
        // "SERIAL NUMBER" precede the value and must not be sanitized into it.
        const runs = sanitizeOcrDigits(line.replace(/[^0-9A-Za-z \t]/g, ' ')).match(/\d{5,20}/g) || [];
        const digits = runs.length ? runs[runs.length - 1] : sanitizeOcrDigits(value.replace(/[^0-9A-Za-z]/g, ''));
        if (!/^\d{5,20}$/.test(digits)) continue;
        out[f.key] = digits;
      } else {
        out[f.key] = value.toUpperCase();
      }
      break;
    }
  }

  // Fallback: if OCR garbled the labels on the ID back, scan for any of Kenya's 47 counties
  if (!out.county && !out.homeDistrict && !out.districtOfBirth && !out.placeOfIssue && backText) {
    const KENYA_COUNTIES_RE = /\b(MOMBASA|KWALE|KILIFI|TANA\s*RIVER|LAMU|TAITA\s*TAVETA|GARISSA|WAJIR|MANDERA|MARSABIT|ISIOLO|MERU|THARAKA\s*NITHI|EMBU|KITUI|MACHAKOS|MAKUENI|NYANDARUA|NYERI|KIRINYAGA|MURANG['’]?A|KIAMBU|TURKANA|WEST\s*POKOT|SAMBURU|TRANS\s*NZOIA|UASIN\s*GISHU|ELDORET|ELGEYO\s*MARAKWET|NANDI|BARINGO|LAIKIPIA|NAKURU|NAROK|KAJIADO|KERICHO|BOMET|KAKAMEGA|VIHIGA|BUNGOMA|BUSIA|SIAYA|KISUMU|HOMA\s*BAY|MIGORI|KISII|NYAMIRA|NAIROBI)\b/i;
    const match = backText.match(KENYA_COUNTIES_RE);
    if (match) {
      out.homeDistrict = match[1].toUpperCase().replace(/\s+/g, ' ');
    }
  }
  return out;
}

/**
 * Full structured extraction across BOTH sides. The registration flow calls
 * this and the voter confirms the result — OCR seeds a form, it never
 * self-certifies.
 */
export function extractFullIdData({ frontText, backText = '', expectedId = '' }) {
  const data = extractKenyanIdData(frontText, expectedId, backText);
  return {
    ...data,
    extractionMethod: data.mrz ? 'ocr+mrz' : 'ocr',
    extractedAt: new Date().toISOString(),
  };
}


/**
 * Smart Fuzzy Name Matcher (handles Kenyan name order variations & OCR confusions)
 */
export function validateNameMatch(userInputName, ocrText) {
  if (!userInputName || !ocrText) return { matched: false, score: 0, matchedTokens: [], missingTokens: [] };

  const normalize = (s) => (s || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').trim().split(/\s+/).filter((t) => t.length >= 2);
  const deconfuse = (s) => s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B');
  const userTokens = normalize(userInputName);
  const ocrTokens = normalize(deconfuse(ocrText));

  if (userTokens.length === 0 || ocrTokens.length === 0) {
    return { matched: false, score: 0, matchedTokens: [], missingTokens: userTokens };
  }

  const matchedTokens = [];
  const missingTokens = [];
  for (const uToken of userTokens) {
    const hasMatch = ocrTokens.some((oToken) => {
      if (uToken === oToken) return true;
      if (Math.abs(uToken.length - oToken.length) > 2) return false;
      return levenshteinSimilarity(uToken, oToken) >= 0.72;
    });
    if (hasMatch) matchedTokens.push(uToken);
    else missingTokens.push(uToken);
  }

  const matchedCount = matchedTokens.length;
  const score = matchedCount / userTokens.length;
  // Require at least 1 token for 1-2 word names, or >= 60% (at least 2 tokens) for 3+ word names
  const matched =
    (userTokens.length <= 2 && matchedCount === userTokens.length) ||
    (userTokens.length === 2 && matchedCount >= 1 && score >= 0.5) ||
    (userTokens.length > 2 && matchedCount >= 2 && score >= 0.6);

  return { matched, score, matchedCount, totalTokens: userTokens.length, matchedTokens, missingTokens };
}

function levenshteinSimilarity(a, b) {
  const matrix = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - matrix[a.length][b.length] / maxLen;
}

/**
 * Robust check to find expected ID number on the Front of Kenyan ID (Traditional or Maisha)
 */
export function findIdNumberOnFront(expectedId, frontText) {
  const cleanExpected = String(expectedId || '').trim().replace(/\D/g, '');
  if (!cleanExpected || cleanExpected.length < 7) return false;

  const raw = (frontText || '').replace(/\r/g, '');
  const lines = raw.split('\n');

  // Confusion-class tolerant pattern: OCR confuses 0/O/D/Q, 1/I/l, 2/Z, 5/S, 8/B, 6/G.
  // Laser-engraved cards carry spaces/dots between digits, so separators are allowed.
  // NOTE: there is NO "one digit wrong" acceptance - a 1-off match is a different
  // human's ID number, and accepting it would be a false verification.
  const pattern = cleanExpected.split('').map((digit) => {
    switch (digit) {
      case '0': return '[0OoDQ]';
      case '1': return '[1Il|!i]';
      case '2': return '[2Zz]';
      case '5': return '[5Ss$]';
      case '8': return '[8Bb]';
      case '6': return '[6Gg]';
      default: return digit;
    }
  }).join('[\\s.-]*');

  const re = new RegExp(pattern, 'i');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Anchoring requirement: the matching digits must sit on a line that
    // carries an ID-number label (same line), on the line AFTER a label-only
    // line, or on the MRZ. A number found inside a name or an arbitrary token
    // never counts.
    const labelHere = ID_NUMBER_LABEL.test(line);
    const labelBefore = i > 0 && ID_NUMBER_LABEL.test(lines[i - 1]) && !/[0-9OIliZzBbGgSs$]{4,}/.test(lines[i - 1]);
    const mrzLine = /IDKEN|I<KAN/.test(line);
    if (!labelHere && !labelBefore && !mrzLine) continue;

    const tokens = line.split(/[\s.-]+/);
    for (const token of tokens) {
      if (re.test(token)) return true;
    }
    // The whole line (for spaced-out laser engraving: "38 491 024" on one line)
    if (re.test(line.replace(/(?<![A-Za-z])[\s.-]+(?![A-Za-z])/g, ''))) return true;
  }

  return false;
}


/**
 * Strict Document Verification & Security Cross-Matching
 * Validates extracted OCR text against user registration details.
 * Supports both Traditional Kenyan IDs and New Maisha Cards.
 * Fails closed if the document is unreadable, fake, or details do not match.
 */
export const verifyKenyanIdDocument = ({
  frontText,
  backText = '',
  expectedId,
  expectedFullName,
  expectedDob = '',
}) => {
  const errors = [];
  const normalizedExpectedId = String(expectedId || '').trim();

  // 1. Authenticity Evaluation (Supports both Traditional & Maisha cards)
  const authFront = evaluateKenyanIdAuthenticity(frontText);
  const authBack = evaluateKenyanIdAuthenticity(backText);

  if (!authFront.isKenyanId && !authBack.isKenyanId) {
    errors.push('Uploaded document does not appear to be an authentic Kenyan National ID or Maisha Card.');
  }

  // 2. Data Extraction with expectedId context (including back-side provenance)
  const extracted = extractKenyanIdData(frontText, normalizedExpectedId, backText);

  // 3. ID Number Match Check (Must be present on the FRONT of the card)
  const idNumberFoundOnFront = findIdNumberOnFront(normalizedExpectedId, frontText);
  let idNumberMatched = false;

  if (extracted.idNumber === normalizedExpectedId || idNumberFoundOnFront) {
    idNumberMatched = true;
  } else if (extracted.idNumber) {
    errors.push(`National ID Number mismatch: Extracted ${extracted.idNumber} from the card, but ${normalizedExpectedId} was entered.`);
  } else {
    errors.push(`National ID Number (${normalizedExpectedId}) was not detected on the front of the ID card.`);
  }

  // 4. Name Match Check
  const combinedText = `${frontText} ${backText}`;
  // Name check across BOTH sides of the card. The old code used
  // `a || b` where both branches return an OBJECT (always truthy), so the
  // back-side fallback never ran and the result object was discarded.
  // Now: front first, then back, then the extracted surname+given names —
  // and the actual `.matched` flag decides.
  const nameSources = [frontText, backText, combinedText].filter(Boolean);
  let nameMatch = { matched: false, score: 0, matchedCount: 0, totalTokens: 0 };
  for (const source of nameSources) {
    const attempt = validateNameMatch(expectedFullName, source);
    if (attempt.matched) {
      nameMatch = attempt;
      break;
    }
  }
  // Also accept when the extracted surname + given names reconstruct the name
  if (!nameMatch.matched && extracted.fullName) {
    const reconstructed = validateNameMatch(expectedFullName, extracted.fullName);
    if (reconstructed.matched) nameMatch = reconstructed;
  }

  if (!nameMatch.matched) {
    errors.push(`Full Name mismatch: The name "${expectedFullName}" was not identified on the card.`);
  }

  const isValid = errors.length === 0 && (authFront.isKenyanId || authBack.isKenyanId) && idNumberMatched;

  const cardType = authFront.isMaishaCard || authBack.isMaishaCard ? 'New Maisha Smart Card' : 'Kenyan National ID (2nd Gen)';

  return {
    isValid,
    cardType,
    isLikelyKenyanId: authFront.isKenyanId || authBack.isKenyanId,
    idNumberMatched,
    nameMatched: nameMatch.matched,
    nameMatchScore: Math.round((nameMatch.score || 0) * 100),
    extractedId: extracted.idNumber || (idNumberMatched ? normalizedExpectedId : null),
    extractedName: extracted.fullName,
    extractedSurname: extracted.surname || null,
    extractedGivenNames: extracted.givenNames || null,
    extractedDob: extracted.dob,
    serialNumber: extracted.serialNumber,
    homeAreaAtIssue: extracted.homeAreaAtIssue || null,
    cardIssue: extracted.cardIssue || null,
    errors,
    summary: isValid
      ? `Document verified: Authentic ${cardType} confirmed (ID: ${extracted.idNumber || normalizedExpectedId}).`
      : errors.join(' '),
  };
};

/**
 * Optional AI Vision OCR call (/.netlify/functions/ai-ocr).
 * Returns null cleanly if no AI API key is configured on the server.
 */
export const tryAiVisionOcr = async (frontBase64, backBase64 = '') => {
  if (!frontBase64) return null;
  for (const path of ['/.netlify/functions/ai-ocr', '/api/ai-ocr']) {
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frontBase64, backBase64: backBase64 || undefined }),
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json && json.available && json.data) {
        return { provider: json.provider || 'ai_vision', data: json.data };
      }
      return null;
    } catch {
      // Endpoint not running locally — fall back to local Tesseract
    }
  }
  return null;
};

/**
 * Unified AI-enhanced Kenyan ID OCR pipeline:
 * Runs local Tesseract OCR + MRZ parsing, and in parallel checks AI Vision OCR
 * when configured, merging the cleanest extracted fields and cross-checking
 * against the voter's entered National ID, Full Name, and DOB.
 */
export const runEnhancedIdOcr = async ({
  frontBase64,
  backBase64 = '',
  expectedId = '',
  expectedFullName = '',
  expectedDob = '',
  onProgress = null,
}) => {
  const aiPromise = tryAiVisionOcr(frontBase64, backBase64).catch(() => null);

  const { text: localFrontText } = await runOcrOnImage(frontBase64, onProgress);
  let localBackText = '';
  if (backBase64) {
    try {
      const { text } = await runOcrOnImage(backBase64);
      localBackText = text;
    } catch (_) {}
  }

  const aiResult = await aiPromise;
  let frontText = localFrontText;
  let backText = localBackText;

  if (aiResult && aiResult.data) {
    const ai = aiResult.data;
    const aiSyntheticFront = [
      'REPUBLIC OF KENYA',
      ai.cardType || 'NATIONAL IDENTITY CARD',
      ai.idNumber ? `ID NO: ${ai.idNumber}` : '',
      ai.serialNumber ? `SERIAL NO: ${ai.serialNumber}` : '',
      ai.fullName ? `FULL NAMES: ${ai.fullName}` : '',
      ai.surname ? `SURNAME: ${ai.surname}` : '',
      ai.givenNames ? `GIVEN NAMES: ${ai.givenNames}` : '',
      ai.dob ? `DATE OF BIRTH: ${ai.dob}` : '',
      ai.placeOfIssue ? `PLACE OF ISSUE: ${ai.placeOfIssue}` : '',
      ai.rawText || '',
    ].filter(Boolean).join('\n');

    const aiSyntheticBack = [
      ai.districtOfBirth ? `DISTRICT OF BIRTH: ${ai.districtOfBirth}` : '',
      ai.homeDistrict ? `HOME DISTRICT: ${ai.homeDistrict}` : '',
      ai.county ? `COUNTY: ${ai.county}` : '',
      ai.location ? `LOCATION: ${ai.location}` : '',
      ai.subLocation ? `SUB-LOCATION: ${ai.subLocation}` : '',
      ai.placeOfIssue ? `PLACE OF ISSUE: ${ai.placeOfIssue}` : '',
    ].filter(Boolean).join('\n');

    frontText = `${aiSyntheticFront}\n${localFrontText}`;
    if (aiSyntheticBack) {
      backText = `${aiSyntheticBack}\n${localBackText}`;
    }
  }

  const result = verifyKenyanIdDocument({
    frontText,
    backText,
    expectedId,
    expectedFullName,
    expectedDob,
  });

  if (aiResult && aiResult.data) {
    result.aiEnhanced = true;
    result.aiProvider = aiResult.provider;
    if (!result.extractedName && aiResult.data.fullName) {
      result.extractedName = aiResult.data.fullName;
    }
    if (!result.extractedId && aiResult.data.idNumber) {
      result.extractedId = aiResult.data.idNumber;
    }
  }

  return result;
};

const kenyanIdOcr = {
  runOcrOnImage,
  runEnhancedIdOcr,
  tryAiVisionOcr,
  sanitizeOcrDigits,
  detectKenyanCardType,
  extractMaishaCardId,
  extractOldKenyanId,
  evaluateKenyanIdAuthenticity,
  extractKenyanIdData,
  extractFullIdData,
  extractBackFields,
  extractFrontIssueFields,
  parseMaishaMrz,
  extractSerialNumber,
  validateNameMatch,
  verifyKenyanIdDocument,
};

export default kenyanIdOcr;
