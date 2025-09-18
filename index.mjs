import express from 'express';

const PORT = process.env.PORT || 3001;
const ENABLE_AI = String(process.env.ENABLE_AI || 'false').toLowerCase() === 'true';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || '4000');

const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true, enabled: ENABLE_AI });
});

async function fetchOpenAIJson(prompt) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: [
          { role: 'system', content: 'You are a strict quantitative trading risk advisor. Output compact JSON with fields aiScore in [0,1] and verdict (short text).' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.1,
        max_tokens: 80
      })
    });
    if (!r.ok) throw new Error(`openai_http_${r.status}`);
    const data = await r.json();
    const text = data.choices?.[0]?.message?.content?.trim() || '';
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    // fallback: try to parse aiScore:
    const m = text.match(/([01](?:\.\d+)?)/);
    const score = m ? Math.max(0, Math.min(1, Number(m[1]))) : 0.5;
    return { aiScore: score, verdict: text.slice(0, 60) || 'ok' };
  } finally {
    clearTimeout(to);
  }
}

app.post('/score', async (req, res) => {
  try {
    const { source = 'unknown', mint = '', features = {} } = req.body || {};
    if (!ENABLE_AI || !OPENAI_API_KEY) {
      return res.json({ ok: true, aiScore: 0.5, verdict: 'disabled' });
    }
    const prompt = `Evaluate a brand-new Solana token for risk-adjusted accumulation. Source=${source}, Mint=${mint}. Features=${JSON.stringify(features)}. Return pure JSON {"aiScore":0..1,"verdict":"..."} only.`;
    const out = await fetchOpenAIJson(prompt);
    const aiScore = Math.max(0, Math.min(1, Number(out.aiScore)));
    const verdict = String(out.verdict || 'ok').slice(0, 140);
    res.json({ ok: true, aiScore, verdict });
  } catch (e) {
    res.status(200).json({ ok: true, aiScore: 0.5, verdict: 'fallback' });
  }
});

app.listen(PORT, () => {
  console.log(`Advisor listening on :${PORT}, enabled=${ENABLE_AI}`);
});
