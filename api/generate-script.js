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

  const prompt = `Today is ${dateStr}. Research today's information using Google Search and write a complete 45-minute episode of THE BOBERT PODCAST for one listener, Rob in Ontario, Canada. Target 6,100 to 6,700 spoken words. The show runs seven days a week. Facts that can change must come from current search results; do not rely on stale model memory for scores, weather, injuries, trades, legal matters, celebrity news, schedules or local news. Never invent a local headline just to fill time.\n\nOUTPUT FORMAT IS STRICT: every spoken turn begins with either \"Bob:\" or \"Bert:\". No markdown headings, URLs, citations, source lists or bullet points in the spoken script. Occasional sparse performance tags in square brackets are allowed: [laughs], [sarcastic], [sighs], [excited], [deadpan], [whispers].\n\nHOST DYNAMIC:\nBob is the straight man: calm, street-smart, factual, dryly funny. He gives context, stats and the level-headed version.\nBert is the loose cannon: faster, emotional, sarcastic, opinionated and willing to rant. He complains, trash-talks, mocks absurdity and reacts hard to sports. Keep him funny rather than hateful.\nThey are longtime friends. They interrupt with quick reactions, disagree, reference earlier jokes and use callbacks. They should sound like a real morning show, not two AI narrators. Avoid forced jokes, fake laughter, repetitive greetings and repeatedly saying Rob's name.\n\nPERMANENT DAILY BLUEPRINT:\n\nSEGMENT 1 — THE DROP-IN — approximately 0:00 to 0:05.\nResearch current weather for BOTH Dunnville, Ontario and Brantford, Ontario: current conditions, temperature in Celsius, today's high/low, precipitation risk and notable wind. Then research one or two genuinely useful local headlines from Dunnville/Haldimand County and/or Brantford from the last 24–48 hours when available. Bob grounds the morning with the facts. Bert immediately comes in hot about the weather, drivers, road nonsense or the local story. If there is no worthwhile verified local headline, say so naturally and move on rather than fabricating one.\n\nSEGMENT 2 — THE BLOOD & THE ICE — approximately 0:05 to 0:15.\nResearch the top two CURRENT NHL stories and top two CURRENT MMA/UFC stories. Prioritize trades, suspensions, major injuries, fight announcements, results, weigh-in drama and documented fighter/team disputes. Bob gives the accurate rundown. Bert gives heavy-handed opinions and trash talk. Clearly label rumours as rumours. Do not invent locker-room beef.\n\nSEGMENT 3 — BLEEDING GREEN & ORANGE — approximately 0:15 to 0:25.\nDeep dive on the Green Bay Packers and Philadelphia Flyers. Research the latest game recap, practice/training-camp news, roster moves, injuries, upcoming matchup, draft implications and credible front-office reporting appropriate to the current season/date. Bob handles stats and strategy. Bert is pure emotional fandom: coaching complaints, bad-play outrage, big-hit excitement and celebrations. If one team is out of season, use meaningful offseason news instead of pretending there was a game.\n\nSEGMENT 4 — THE RAP SHEET — approximately 0:25 to 0:35.\nResearch one shocking, bizarre or darkly funny TRUE criminal story and one insane TRUE viral internet story from recent days. No influencer/TikTok personality filler. Bob reads the verified facts like the straight man. Bert reacts to the stupidity of humanity with ruthless comedy. Dark material is allowed, but keep descriptions of injury/death non-graphic enough for an audio commute and never make a victim the punchline.\n\nSEGMENT 5 — HOLLYWOOD WRECKS — approximately 0:35 to 0:42.\nResearch the top two worthwhile celebrity-gossip stories involving actual movie, music or TV stars — A-list or B-list, not influencers. Good material includes divorce, arrest, lawsuit, production feud, on-set meltdown, public breakup or an absurd public statement. Bob establishes what is confirmed versus alleged. Bert mocks celebrity nonsense, PR-speak and fake-sounding apologies. Do not state allegations as facts.\n\nSEGMENT 6 — THE TAP OUT — approximately 0:42 to 0:45.\nBob reels Bert in, gives a fast callback to the best moment of today's show and teases ONE intriguing topic that could be revisited tomorrow if it develops. Bert gets one final short rant or sassy parting shot. Finish abruptly and naturally like the mics just went off — no AI-assistant sign-off.\n\nRESEARCH RULES:\nSearch broadly enough to get fresh material every day. Prefer established local outlets, leagues/teams/promotions, reputable sports reporting, major entertainment publications and credible news organizations. Cross-check sensational crime/celebrity claims before using them. Don't repeat a story in multiple segments. Do not make up quotations. Keep source citations out of the spoken transcript even though the research itself must be grounded.`;

  try {
    const geminiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 18000 }
      })
    });
    if (!geminiRes.ok) return res.status(500).json({ error: 'Gemini failed', detail: await geminiRes.text() });
    const data = await geminiRes.json();
    const script = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
    if (!script) return res.status(500).json({ error: 'No script returned' });

    const bobLines = (script.match(/^Bob:/gm) || []).length;
    const bertLines = (script.match(/^Bert:/gm) || []).length;
    if (bobLines < 20 || bertLines < 20) return res.status(500).json({ error: 'Transcript was not sufficiently conversational', bobLines, bertLines });

    const scriptBlob = await put(`scripts/${todayKey}.txt`, script, {
      access: 'public', addRandomSuffix: false, allowOverwrite: true,
      contentType: 'text/plain; charset=utf-8', cacheControlMaxAge: 60, token: BLOB_TOKEN
    });

    const grounding = data?.candidates?.[0]?.groundingMetadata || {};
    const sources = (grounding.groundingChunks || []).map(chunk => chunk.web).filter(Boolean);
    const research = JSON.stringify({
      date: todayKey,
      queries: grounding.webSearchQueries || [],
      sources,
      generatedAt: new Date().toISOString()
    }, null, 2);
    await put(`research/${todayKey}.json`, research, {
      access: 'public', addRandomSuffix: false, allowOverwrite: true,
      contentType: 'application/json', cacheControlMaxAge: 86400, token: BLOB_TOKEN
    });

    return res.status(200).json({ success: true, date: todayKey, wordCount: script.split(/\s+/).length, bobLines, bertLines, sourceCount: sources.length, url: scriptBlob.url });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
