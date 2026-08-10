const { put } = require('@vercel/blob');
const { torontoDateKey } = require('../lib/podcast');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
  if (!GEMINI_KEY || !BLOB_TOKEN) return res.status(500).json({ error: 'Missing server configuration' });

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'America/Toronto', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const todayKey = torontoDateKey(now);

  const prompt = `Today is ${dateStr}. Create a complete two-host MORNING DRIVE podcast transcript for one listener, Rob in Ontario, Canada. Use Google Search grounding for current facts. Target 5,700 to 6,200 spoken words so the finished show lands around 38 to 45 minutes once natural pauses and banter are included.\n\nOUTPUT FORMAT IS STRICT: every spoken turn must begin with either \"Bob:\" or \"Bert:\". No markdown headings, citations, URLs, source lists or stage directions except occasional audio-performance tags in square brackets such as [laughs], [sarcastic], [sighs], [excited] or [whispers]. Those tags should be sparse and natural.\n\nPERSONALITY: Bob is calm, informed and dryly funny. Bert is quicker, curious and lightly sarcastic. They are longtime friends, not newsreaders. They should react to each other, challenge weak takes, make short jokes, use callbacks, and transition naturally. Avoid fake overenthusiasm, repetitive greetings, forced jokes and repeatedly saying Rob's name. Do not invent personal facts.\n\nCONTENT MIX:\n- useful Ontario/Canada and major world news, but do not let politics dominate\n- sports: major NFL, NHL and other genuinely interesting sports news, scores, injuries, trades, rumours and upcoming games\n- technology: AI, Android, gadgets, software, streaming/IPTV technology, app development and unusual new products\n- business/building: construction, lumber/building materials, housing or business stories only when actually interesting\n- vanlife/skoolie/off-grid power or travel when there is something fresh\n- 2 to 4 weird, funny or unbelievable TRUE recent stories\n- one deeper rabbit-hole story from science, history, business, crime, engineering or technology\n\nPACING GUIDE: cold open ~2 min; what matters today ~5 min; sports ~8 min; tech/AI ~8 min; weird/funny ~7 min; deep dive ~7 min; quick hits and relaxed sign-off ~3 min. Keep facts current, distinguish confirmed information from rumours, and avoid repeating stories. If current weather cannot be reliably grounded, skip it. End like two friends wrapping a morning show, not an AI assistant signing off.`;

  try {
    const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 16000 }
      })
    });
    if (!geminiRes.ok) return res.status(500).json({ error: 'Gemini failed', detail: await geminiRes.text() });
    const data = await geminiRes.json();
    const script = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
    if (!script) return res.status(500).json({ error: 'No script returned' });

    const bobLines = (script.match(/^Bob:/gm) || []).length;
    const bertLines = (script.match(/^Bert:/gm) || []).length;
    if (bobLines < 10 || bertLines < 10) return res.status(500).json({ error: 'Transcript was not sufficiently conversational', bobLines, bertLines });

    const blob = await put(`scripts/${todayKey}.txt`, script, {
      access: 'public', addRandomSuffix: false, allowOverwrite: true,
      contentType: 'text/plain; charset=utf-8', cacheControlMaxAge: 60, token: BLOB_TOKEN
    });
    return res.status(200).json({ success: true, date: todayKey, wordCount: script.split(/\s+/).length, bobLines, bertLines, url: blob.url });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
