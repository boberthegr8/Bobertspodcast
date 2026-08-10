module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
  if (!GEMINI_KEY || !BLOB_TOKEN) return res.status(500).json({ error: 'Missing server configuration' });

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'America/Toronto', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year:'numeric',month:'2-digit',day:'2-digit' }).format(now);

  const prompt = `Today is ${dateStr}. Create Rob's personal MORNING DRIVE audio show. Spoken text only — no markdown, links, citations, stage directions, bullet lists or headings. Target 5,200 to 5,800 spoken words so Android TTS runs about 38–45 minutes. Use Google Search grounding and use CURRENT information from today or the last few days whenever the topic is time-sensitive.

Audience: one listener, Rob in Ontario, Canada. Make it feel like a smart, funny radio host who knows him — conversational, mildly sarcastic when appropriate, never cheesy. Keep transitions natural. Do not repeatedly say his name.

CONTENT MIX:
- quick Ontario/Canada morning news worth actually knowing, without turning the show into politics
- sports: biggest NFL, NHL and major sports stories, scores, injuries, trades, rumours and upcoming games
- technology: AI, Android, gadgets, software, streaming/IPTV technology, app development and unusual new products
- business/building: construction, lumber/building materials, housing or useful business stories only when interesting
- vanlife/skoolie/off-grid power or travel items when there is genuinely something new
- 2 to 4 weird, funny or unbelievable true stories from recent news
- one deeper rabbit-hole story (science, history, business, crime, engineering or technology) that is genuinely entertaining

FORMAT PACING: cold open 2 min; what's happening today 5 min; sports 8 min; tech/AI 8 min; weird/funny stories 7 min; deep-dive 7 min; quick hits + upbeat sign-off 3 min. Avoid repeating facts. Clearly distinguish confirmed facts from rumours. Do not invent weather; if reliable current weather cannot be grounded, skip it. End naturally for a drive-to-work show.`;

  try {
    const geminiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + GEMINI_KEY, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ contents:[{parts:[{text:prompt}]}], tools:[{googleSearch:{}}], generationConfig:{temperature:0.85,maxOutputTokens:14000} })
    });
    if (!geminiRes.ok) return res.status(500).json({ error:'Gemini failed', detail:await geminiRes.text() });
    const data=await geminiRes.json();
    const script=(data?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n').trim();
    if (!script) return res.status(500).json({error:'No script returned'});
    const filename='scripts/'+todayKey+'.txt';
    const blobRes=await fetch('https://blob.vercel-storage.com/'+filename,{method:'PUT',headers:{Authorization:'Bearer '+BLOB_TOKEN,'Content-Type':'text/plain; charset=utf-8'},body:script});
    const blobText=await blobRes.text();
    if(!blobRes.ok) return res.status(500).json({error:'Blob upload failed',detail:blobText});
    return res.status(200).json({success:true,date:todayKey,wordCount:script.trim().split(/\s+/).length});
  } catch(err) { return res.status(500).json({error:err.message}); }
};
