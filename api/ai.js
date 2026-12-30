
const URL_AI = 'https://api.experientiallabs.ai/v1/chat/completions';

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-App-Code');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  const { EXPLABS_API_KEY, APP_CODE } = process.env;
  if (!EXPLABS_API_KEY || !APP_CODE) return res.status(500).json({ error: 'setup', detail: 'EXPLABS_API_KEY / APP_CODE' });

  let code = '';
  try { code = decodeURIComponent(req.headers['x-app-code'] || ''); } catch {}
  if (code !== APP_CODE) return res.status(401).json({ error: 'code' });

  let messages;
  try {
    const { contents } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (JSON.stringify(contents).length > 4e6) return res.status(413).json({ error: 'big' });

    messages = contents.map(m => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.parts.some(p => p.inline_data)
        ? m.parts.map(p => p.inline_data
            ? { type: 'image_url', image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } }
            : { type: 'text', text: p.text })
        : m.parts.map(p => p.text).join('\n')
    }));

    if (!messages.length) throw new Error('empty');
  } catch {
    return res.status(400).json({ error: 'bad' });
  }

  try {
    const r = await fetch(URL_AI, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${EXPLABS_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ model: 'gpt-6-luna', messages }),
      signal: AbortSignal.timeout(55000)
    });

    const d = await r.json().catch(() => null);
    const text = d?.choices?.[0]?.message?.content;

    if (r.ok && text) return res.status(200).json({ text, cost: d.usage?.cost });

    return res.status(r.ok ? 502 : r.status).json({
      error: r.status === 429 ? 'limit' : 'server',
      detail: String(d?.error?.message || 'no reply').slice(0, 300)
    });
  } catch (e) {
    return res.status(502).json({ error: 'server', detail: e.name });
  }
};
