/**
 * Netlify Serverless Function: ai-ocr
 * POST /.netlify/functions/ai-ocr (proxied as POST /api/ai-ocr)
 *
 * Optional AI-powered Vision OCR for Kenyan National IDs (2nd Gen & Maisha Card).
 * Uses GEMINI_API_KEY or OPENAI_API_KEY if configured on the server; otherwise
 * returns { available: false } so the client seamlessly uses local Tesseract + MRZ.
 */

'use strict';

const EXTRACTION_PROMPT = `You are a Kenyan National ID & Maisha Card document parser.
Extract the visible fields from the provided ID card image(s) (front, and optional back).
Return ONLY valid JSON with these exact keys (use null if not clearly visible):
{
  "cardType": "New Maisha Smart Card" | "Kenyan National ID (2nd Gen)" | null,
  "idNumber": "digits only, 7-9 or 14 digits",
  "serialNumber": "card serial / card no digits only",
  "fullName": "FULL NAME IN UPPERCASE",
  "surname": "SURNAME IN UPPERCASE",
  "givenNames": "GIVEN NAMES IN UPPERCASE",
  "dob": "YYYY-MM-DD",
  "sex": "M" | "F" | null,
  "districtOfBirth": "UPPERCASE or null",
  "homeDistrict": "UPPERCASE or null",
  "county": "UPPERCASE or null",
  "location": "UPPERCASE or null",
  "subLocation": "UPPERCASE or null",
  "placeOfIssue": "UPPERCASE or null",
  "rawText": "all readable text lines separated by newline"
}`;

function stripDataUrlPrefix(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (m) return { mimeType: m[1], base64: m[2] };
  return { mimeType: 'image/jpeg', base64: dataUrl };
}

function parseJsonResponse(text) {
  if (!text) return null;
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGeminiVision(frontBase64, backBase64, apiKey) {
  const parts = [{ text: EXTRACTION_PROMPT }];
  const front = stripDataUrlPrefix(frontBase64);
  if (front) {
    parts.push({ inline_data: { mime_type: front.mimeType, data: front.base64 } });
  }
  const back = stripDataUrlPrefix(backBase64);
  if (back) {
    parts.push({ inline_data: { mime_type: back.mimeType, data: back.base64 } });
  }

  const model = process.env.GEMINI_OCR_MODEL || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini Vision HTTP ${res.status}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return parseJsonResponse(text);
}

async function callOpenAiVision(frontBase64, backBase64, apiKey) {
  const content = [{ type: 'text', text: EXTRACTION_PROMPT }];
  if (frontBase64) {
    content.push({ type: 'image_url', image_url: { url: frontBase64, detail: 'high' } });
  }
  if (backBase64) {
    content.push({ type: 'image_url', image_url: { url: backBase64, detail: 'high' } });
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_OCR_MODEL || 'gpt-4o-mini',
      temperature: 0,
      max_tokens: 1024,
      messages: [{ role: 'user', content }],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI Vision HTTP ${res.status}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  return parseJsonResponse(text);
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  const openAiKey = process.env.OPENAI_API_KEY;

  if (!geminiKey && !openAiKey) {
    return json(200, { available: false, reason: 'No AI Vision API key configured' });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'Invalid JSON body' });
  }

  const { frontBase64, backBase64 } = body;
  if (!frontBase64) {
    return json(400, { error: 'frontBase64 is required' });
  }

  try {
    const parsed = geminiKey
      ? await callGeminiVision(frontBase64, backBase64, geminiKey)
      : await callOpenAiVision(frontBase64, backBase64, openAiKey);

    if (!parsed) {
      return json(200, { available: false, reason: 'AI response could not be parsed' });
    }

    return json(200, {
      available: true,
      provider: geminiKey ? 'gemini_vision' : 'openai_vision',
      data: parsed,
    });
  } catch (err) {
    console.warn('[ai-ocr] AI Vision failed:', err.message);
    return json(200, { available: false, reason: err.message });
  }
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
    body: JSON.stringify(body),
  };
}
