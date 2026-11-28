/**
 * Netlify Serverless Function: ai-face-match
 * POST /.netlify/functions/ai-face-match (proxied as POST /api/ai-face-match)
 *
 * Optional AI Vision forensic facial feature comparison (eyes, nose, mouth,
 * jawline, ears) between the Kenyan National ID portrait and the live selfie.
 * Uses GEMINI_API_KEY or OPENAI_API_KEY if configured; otherwise returns
 * { available: false } so the client uses local 128D + 68-landmark geometry.
 */

'use strict';

const FACE_MATCH_PROMPT = `You are a strict forensic biometric facial verification examiner.
Compare Image 1 (National ID card portrait) and Image 2 (live webcam selfie).
Carefully inspect these specific anatomical features:
1. Eyes (inter-ocular spacing, eye shape, eyelid fold, eyebrow arch)
2. Nose (bridge width, tip shape, nostril width, nose-to-lip philtrum)
3. Ears & Jawline (ear shape if visible, cheekbones, chin & jaw contour)
4. Mouth (lip fullness, width relative to nose/eyes)

Account for normal aging, lighting, or ID lamination glare, BUT reject different individuals even if they share gender, age, or ethnicity.
Return ONLY valid JSON with these exact keys:
{
  "samePerson": true | false,
  "confidence": 0-100,
  "eyesMatch": "match" | "different" | "unclear",
  "noseMatch": "match" | "different" | "unclear",
  "jawAndEarsMatch": "match" | "different" | "unclear",
  "mouthMatch": "match" | "different" | "unclear",
  "reason": "concise 1-sentence explanation referencing facial features"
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

async function callGeminiFaceMatch(idImage, selfieImage, apiKey) {
  const idPart = stripDataUrlPrefix(idImage);
  const selfiePart = stripDataUrlPrefix(selfieImage);
  if (!idPart || !selfiePart) return null;

  const model = process.env.GEMINI_OCR_MODEL || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: FACE_MATCH_PROMPT },
            { inline_data: { mime_type: idPart.mimeType, data: idPart.base64 } },
            { inline_data: { mime_type: selfiePart.mimeType, data: selfiePart.base64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 512 },
    }),
  });

  if (!res.ok) throw new Error(`Gemini FaceMatch HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return parseJsonResponse(text);
}

async function callOpenAiFaceMatch(idImage, selfieImage, apiKey) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_OCR_MODEL || 'gpt-4o-mini',
      temperature: 0,
      max_tokens: 512,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: FACE_MATCH_PROMPT },
            { type: 'image_url', image_url: { url: idImage, detail: 'high' } },
            { type: 'image_url', image_url: { url: selfieImage, detail: 'high' } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) throw new Error(`OpenAI FaceMatch HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  return parseJsonResponse(text);
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { available: false, error: 'Method not allowed' });
  }

  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '';
  const openaiKey = process.env.OPENAI_API_KEY || '';

  if (!geminiKey && !openaiKey) {
    return json(200, {
      available: false,
      reason: 'No AI Vision API key configured; using local 128D + 68-landmark biometric verification.',
    });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { available: false, error: 'Invalid JSON payload' });
  }

  const { idImage, selfieImage } = payload;
  if (!idImage || !selfieImage) {
    return json(400, { available: false, error: 'idImage and selfieImage are required' });
  }

  try {
    let data = null;
    let provider = null;
    if (geminiKey) {
      data = await callGeminiFaceMatch(idImage, selfieImage, geminiKey);
      provider = 'gemini';
    }
    if (!data && openaiKey) {
      data = await callOpenAiFaceMatch(idImage, selfieImage, openaiKey);
      provider = 'openai';
    }
    if (!data) {
      return json(200, { available: false, reason: 'AI Vision returned unparseable result.' });
    }
    return json(200, { available: true, provider, data });
  } catch (err) {
    console.warn('[ai-face-match] failed:', err.message);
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
