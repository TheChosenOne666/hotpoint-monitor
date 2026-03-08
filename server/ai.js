try {
  require('dotenv').config();
} catch (e) {
  // dotenv not installed in this environment; continue with process.env
}

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_API_URL = process.env.OPENROUTER_API_URL || 'https://api.openrouter.ai/v1/chat/completions';
const VOLC_API_KEY = process.env.ARK_API_KEY || process.env.VOLC_API_KEY;
const VOLC_BASE_URL = process.env.VOLC_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3';

// Lazy fetch import: only require node-fetch when we actually need to call remote API.
let _fetch;
function getFetch() {
  if (_fetch) return _fetch;
  if (typeof globalThis.fetch === 'function') {
    _fetch = globalThis.fetch.bind(globalThis);
  } else {
    try {
      _fetch = require('node-fetch');
    } catch (e) {
      _fetch = null;
    }
  }
  return _fetch;
}

async function analyzeContent(title, content, keyword) {
  // If no OpenRouter key configured, run a lightweight heuristic mock for local testing.
  if (!OPENROUTER_API_KEY) {
    const combined = `${title}\n${content}`.toLowerCase();
    const containsKeyword = combined.includes((keyword || '').toLowerCase());
    const score = containsKeyword ? 0.7 + Math.random() * 0.3 : Math.random() * 0.4;
    const is_hot = score > 0.6;
    const summary = is_hot ? `${title} — 由本地规则判断为可能热点，需在线模型复核。` : `${title} — 未识别为显著热点。`;
    return {
      is_hot,
      score: Number(score.toFixed(2)),
      summary,
      authenticity: { verdict: is_hot ? 'likely' : 'unknown', confidence: Number(score.toFixed(2)) },
      relevance: { score: Number(score.toFixed(2)) },
      importance: { level: is_hot ? 3 : 1 }
    };
  }

  const fetch = getFetch();
  if (!fetch) {
    console.warn('No fetch available to call OpenRouter; falling back to heuristic.');
    return { is_hot: false, score: 0, summary: '' };
  }
  // Prefer VolcEngine (GLM-4.7) if configured
  if (VOLC_API_KEY) {
    try {
      const volcRes = await fetch(`${VOLC_BASE_URL}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${VOLC_API_KEY}`
        },
        body: JSON.stringify({
          model: 'glm-4-7-251222',
          input: [ { role: 'user', content: `Title: ${title}\nKeyword: ${keyword}\nContent: ${content}\n\nAnalyze the item using the following pipeline and return ONLY a JSON object with these fields:
  - "is_hot": boolean (whether this should be considered a hotspot and immediately pushed)
  - "score": number (0-1 relevance/confidence score)
  - "summary": string (brief generated summary, 1-3 sentences)
  - "authenticity": { "verdict": "real" | "fake" | "uncertain", "confidence": number }
  - "relevance": { "score": number }
  - "importance": { "level": integer (1-5) }
Only return valid JSON. Use conservative thresholds for "is_hot". Do not include any additional text.` } ],
          // tools could be added here if needed
        })
      });
      if (!volcRes.ok) {
        console.error('VolcEngine error', await volcRes.text());
      } else {
        const data = await volcRes.json();
        // Attempt multiple common response shapes
        let text = '';
        if (data.output_text) text = data.output_text;
        else if (data.output && Array.isArray(data.output) && data.output[0] && data.output[0].content) {
          // content may be an array
          const c = data.output[0].content;
          if (typeof c === 'string') text = c;
          else if (Array.isArray(c) && c[0] && c[0].text) text = c[0].text;
        } else if (data.choices && data.choices[0] && data.choices[0].message) {
          text = data.choices[0].message.content;
        } else if (data.choices && data.choices[0] && data.choices[0].text) {
          text = data.choices[0].text;
        }

        try {
          const parsed = JSON.parse(text.trim());
          return parsed;
        } catch (e) {
          // fallback to search for JSON substring
          const m = text.match(/\{[\s\S]*\}/);
          if (m) {
            try { return JSON.parse(m[0]); } catch (e2) {}
          }
        }
      }
    } catch (e) {
      console.error('VolcEngine call failed', e);
    }
  }

  // Fallback to OpenRouter if configured
  if (OPENROUTER_API_KEY) {
    try {
      const system = `You are an assistant that analyzes scraped items for authenticity, relevance, importance, and summarizes content. Use the following pipeline: authenticity check -> relevance scoring -> importance level -> concise summary. Respond ONLY with a JSON object with keys: is_hot (boolean), score (0-1), summary (string), authenticity (object with verdict and confidence), relevance (object with score), importance (object with level 1-5). Do not include any commentary.`;
      const user = `Title: ${title}\nKeyword: ${keyword}\nContent: ${content}\n\nFollow the pipeline and return only JSON as described.`;
      const body = { model: 'gpt-4o-mini', messages: [ { role: 'system', content: system }, { role: 'user', content: user } ], max_tokens: 400 };
      const res = await fetch(OPENROUTER_API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENROUTER_API_KEY}` }, body: JSON.stringify(body) });
      if (!res.ok) { console.error('OpenRouter error', await res.text()); }
      else {
        const data = await res.json();
        let text = '';
        if (data.choices && data.choices[0] && data.choices[0].message) text = data.choices[0].message.content;
        else if (data.choices && data.choices[0] && data.choices[0].text) text = data.choices[0].text;
        try { return JSON.parse(text); } catch (e) { const m = text.match(/\{[\s\S]*\}/); if (m) try { return JSON.parse(m[0]); } catch (e2) {} }
      }
    } catch (e) {
      console.error('OpenRouter call failed', e);
    }
  }

  // final fallback: return low-confidence empty result
  return { is_hot: false, score: 0, summary: '' };
}

module.exports = { analyzeContent };
