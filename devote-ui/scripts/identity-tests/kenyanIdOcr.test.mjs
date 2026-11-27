/* OCR extraction tests — synthetic card text, pure functions. */
import fs from "fs";
import os from "os";
import path from "path";
import * as url from "url";

const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, "../..");
const src = path.join(REPO, "src", "utils", "kenyanIdOcr.js");
const dir = path.join(os.tmpdir(), "opencode", "ocrtest");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
fs.writeFileSync(path.join(dir, "tesseract-shim.mjs"), 'export const createWorker = async () => ({ setParameters: async () => {}, recognize: async () => ({ data: { text: "", confidence: 0 } }) });' ); // no-op-worker
fs.writeFileSync(
  path.join(dir, "imageOptimizer-shim.mjs"),
  "export const prepareImageForOcr = async (x) => x;"
);
let ocrSource = fs.readFileSync(src, "utf8");
ocrSource = ocrSource
  .replace("from 'tesseract.js'", 'from "./tesseract-shim.mjs"')
  .replace("from './imageOptimizer'", 'from "./imageOptimizer-shim.mjs"');
fs.writeFileSync(path.join(dir, "kenyanIdOcr.mjs"), ocrSource);

import(url.pathToFileURL(path.join(dir, "kenyanIdOcr.mjs")).href).then((M) => {
  let pass = 0;
  let fail = 0;
  const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log("PASS -", name); }
    else { fail++; console.log("FAIL -", name, extra !== undefined ? "=> " + JSON.stringify(extra) : ""); }
  };

  // ---- The reported bug: CARD NO (serial) vs ID NO ----
  const front = [
    "REPUBLIC OF KENYA",
    "IDENTITY CARD",
    "ID NO 12345678",
    "FULL NAMES BILLY OTWORI",
    "DATE OF BIRTH 12.03.1995",
    "CARD NO 38491024",
    "DISTRICT OF BIRTH MOMBASA",
  ].join("\n");

  ok("ID NO wins; CARD NO (serial) is not returned as the ID", M.extractKenyanIdData(front).idNumber === "12345678", M.extractKenyanIdData(front).idNumber);
  ok("serial captured separately", M.extractKenyanIdData(front).serialNumber === "38491024", M.extractKenyanIdData(front).serialNumber);
  ok("CARD NO alone cannot become the ID number", M.extractMaishaCardId("MAISHA CARD\nCARD NO 99221144\nSURNAME KAMAU\n") === null, M.extractMaishaCardId("MAISHA CARD\nCARD NO 99221144\nSURNAME KAMAU\n"));
  ok("noise line (CARD NO) is excluded in the standalone scan", M.extractMaishaCardId("MAISHA CARD\nSURNAME KAMAU\nCARD NO 99221144\nEXPIRY DATE 15.02.2034\n") === null);

  // ---- 14-digit Maisha Namba ----
  const maishaFront = [
    "JAMHURI YA KENYA - KITAMBULISHO",
    "MAISHA NAMBA 12345678901234",
    "SURNAME KAMAU",
    "GIVEN NAMES ANN",
    "DATE OF BIRTH 04.07.1991",
    "SERIAL NO KZ8842",
  ].join("\n");
  ok("14-digit Maisha Namba is extracted", M.extractMaishaCardId(maishaFront) === "12345678901234", M.extractMaishaCardId(maishaFront));
  const fullMaisha = M.extractKenyanIdData(maishaFront);
  ok("maisha idNumberKind = maisha_namba", fullMaisha.idNumberKind === "maisha_namba", fullMaisha.idNumberKind);
  ok("legacy idNumberKind = legacy", M.extractKenyanIdData(front).idNumberKind === "legacy");
  ok("14-digit accepted in shared length class", M.KENYAN_ID_LENGTH_CLASS.test("12345678901234"));

  // ---- same-line ID NO on Maisha (label and value on one line) ----
  ok("same-line 'ID NO 38491024' resolves to the ID", M.extractMaishaCardId("MAISHA CARD\nID NO 38491024\nSURNAME OTIENO\n") === "38491024", M.extractMaishaCardId("MAISHA CARD\nID NO 38491024\nSURNAME OTIENO\n"));

  // ---- 2nd-gen label variants ----
  ok("2nd-gen: ID NUMBER 33889911", M.extractOldKenyanId("REPUBLIC OF KENYA\nIDENTITY CARD\nID NUMBER 33889911\nFULL NAMES JANE MUTHONI\n") === "33889911", M.extractOldKenyanId("REPUBLIC OF KENYA\nIDENTITY CARD\nID NUMBER 33889911\nFULL NAMES JANE MUTHONI\n"));
  ok("Kiswahili label NAMBARI YA KITAMBULISHO", M.extractOldKenyanId("JAMHURI YA KENYA\nKITAMBULISHO\nNAMBARI YA KITAMBULISHO 26778811\n") === "26778811", M.extractOldKenyanId("JAMHURI YA KENYA\nKITAMBULISHO\nNAMBARI YA KITAMBULISHO 26778811\n"));

  // ---- OCR damage: ID written as 1D NO ----
  ok("OCR-damaged '1D NO 44556677'", M.extractMaishaCardId("MAISHA CARD\n1D NO 44556677\nSURNAME WEKESA\n") === "44556677", M.extractMaishaCardId("MAISHA CARD\n1D NO 44556677\nSURNAME WEKESA\n"));

  // ---- findIdNumberOnFront security ----
  ok("findIdNumberOnFront: matches ID-anchored value", M.findIdNumberOnFront("12345678", front) === true);
  ok("findIdNumberOnFront: does not match a name substring", M.findIdNumberOnFront("12345678", "FULL NAMES 12345678X") === false, "name-suffix match");
  ok("findIdNumberOnFront: 1-digit-wrong value is NOT accepted", M.findIdNumberOnFront("12345679", front) === false, "fuzzy-accepted");

  // ---- back side fields ----
  const back = [
    "REG. 136C SERIAL NUMBER 5544332211",
    "WILAYA YA KUZALIWA MOMBASA",
    "WILAYA YA MAKAO MANDERA",
    "TARAFA LAFE",
    "ENEO LA BUNGE MANDERA NORTH",
    "MTAA ELDEROW",
    "MTAA MDOGO SHANKAR",
    "ANWANI P.O BOX 12 ELDEROW",
  ].join("\n");
  const backFields = M.extractBackFields(back);
  ok("back: districtOfBirth extracted", backFields.districtOfBirth === "MOMBASA", backFields.districtOfBirth);
  ok("back: homeDistrict extracted", backFields.homeDistrict === "MANDERA", backFields.homeDistrict);
  ok("back: division extracted", backFields.division === "LAFE", backFields.division);
  ok("back: constituency extracted", backFields.constituency === "MANDERA NORTH", backFields.constituency);
  ok("back: subLocation extracted", backFields.subLocation === "SHANKAR", backFields.subLocation);
  ok("back: serial extracted", backFields.serialNumber === "5544332211", backFields.serialNumber);

  const fullBoth = M.extractFullIdData({ frontText: front, backText: back });
  ok("full record: birth district differs from home district (both preserved)", fullBoth.homeAreaAtIssue && fullBoth.homeAreaAtIssue.districtOfBirth === "MOMBASA" && fullBoth.homeAreaAtIssue.homeDistrict === "MANDERA");

  // English labels too
  const backEnglish = ["SERIAL NO 7788990011", "DISTRICT OF BIRTH KISUMU", "DISTRICT KISUMU", "DIVISION KISUMU EAST", "CONSTITUENCY KISUMU WEST", "SUB-LOCATION KARATENGI", "VILLAGE KARATENGI"].join("\n");
  const be = M.extractBackFields(backEnglish);
  ok("english back: districtOfBirth", be.districtOfBirth === "KISUMU", be.districtOfBirth);
  ok("english back: sub-location", be.subLocation === "KARATENGI", be.subLocation);

  // ---- MRZ (forgery anchor) — TD1 30-char lines ----
  const mrzLine1 = "IDKEN" + "<".repeat(25);                       // 30 chars
  const mrzLine2 = "111111111" + "7" + "KEN" + "950312" + "1" + "M" + "350215" + "KEN"; // 9+1+3+6+1+1+6+3 = 30
  const mrzFront = [
    "MAISHA CARD",
    "ID NO 111111111",
    mrzLine1,
    mrzLine2,
    "OTWORI<<BILLY<<<<<<<<<<<<<<<<<<<<<<",
  ].join("\n");
  const mrzResult = M.extractKenyanIdData(mrzFront);
  ok("MRZ parsed: docNumber", mrzResult.mrz && mrzResult.mrz.docNumber === "111111111", mrzResult.mrz && mrzResult.mrz.docNumber);
  ok("MRZ parse: no false positive on non-MRZ text", M.parseMaishaMrz(front) === null);

  const mrzMismatch = [
    "MAISHA CARD",
    "ID NO 222222222",
    mrzLine1,
    mrzLine2,
  ].join("\n");
  const mismatchResult = M.extractKenyanIdData(mrzMismatch);
  ok("MRZ vs visual mismatch raises a discrepancy (fraud signal)", mismatchResult.discrepancies.some((d) => d.field === "idNumber" && d.mrz === "111111111"), mismatchResult.discrepancies);

  
// ---- name matching across BOTH sides ----
const frontName = ["REPUBLIC OF KENYA", "IDENTITY CARD", "ID NO 33445566", "FULL NAMES BILLY OTWORI OMONDI", "DATE OF BIRTH 12.03.1995"].join("\n");
const backName = ["REG. 136C SERIAL NUMBER 5544332211", "WILAYA YA KUZALIWA MOMBASA", "BILLY OTWORI OMONDI", "WILAYA YA MAKAO MANDERA"].join("\n");

ok("validateNameMatch: full name on the FRONT", M.validateNameMatch("Billy Otori Omondi", frontName).matched === true);
ok("validateNameMatch: name ON THE BACK only (the dead-|| case)", M.validateNameMatch("Billy Otori Omondi", backName).matched === true);
ok("validateNameMatch: name split across front AND back", M.validateNameMatch("Billy Otori Omondi", frontName + "\n" + backName).matched === true);
ok("validateNameMatch: wrong name does NOT match", M.validateNameMatch("Jane Wanjiku Muthoni", frontName).matched === false);
ok("validateNameMatch: one-token-of-five does NOT match (no false accept)", M.validateNameMatch("Zed Kiprop Arap Bett", frontName).matched === false);

// verifyKenyanIdDocument end-to-end: name from the back only
const doc = M.verifyKenyanIdDocument({
  frontText: frontName,
  backText: backName,
  expectedId: "33445566",
  expectedFullName: "Billy Otori Omondi",
  expectedDob: "1995-03-12",
});
ok("verify: id matches + name from back => idNumberMatched", doc.idNumberMatched === true);
ok("verify: name matched from the back (fixed dead ||)", doc.nameMatched === true);
ok("verify: extracted full name", doc.extractedName === "BILLY OTWORI OMONDI" || doc.extractedName === "BILLY OTWORI OMONDI", doc.extractedName);
ok("verify: dob extracted from the front", doc.extractedDob === "1995-03-12", doc.extractedDob);

const docBadName = M.verifyKenyanIdDocument({
  frontText: frontName,
  backText: backName,
  expectedId: "33445566",
  expectedFullName: "Someone Else Entirely",
  expectedDob: "1995-03-12",
});
ok("verify: wrong name fails with a clear error", docBadName.nameMatched === false && docBadName.errors.some(e => /mismatch/i.test(e)));

console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}).catch((e) => {
  console.error("TEST LOAD ERROR:", e);
  process.exit(1);
});