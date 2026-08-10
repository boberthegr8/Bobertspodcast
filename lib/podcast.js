const { head, put } = require('@vercel/blob');

const PART_COUNT = 6;
const GEMINI_TTS_MODEL = 'gemini-3.1-flash-tts-preview';

function torontoDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date);
}

async function readBlobText(pathname) {
  const meta = await head(pathname, { token: process.env.BLOB_READ_WRITE_TOKEN });
  const r = await fetch(meta.url);
  if (!r.ok) throw new Error(`Unable to read ${pathname}: ${r.status}`);
  return await r.text();
}

function splitTranscript(script, count = PART_COUNT) {
  const lines = script.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return [];
  const totalChars = lines.reduce((n, line) => n + line.length, 0);
  const target = totalChars / count;
  const chunks = [];
  let current = [];
  let chars = 0;

  for (let i = 0; i < lines.length; i++) {
    const remainingLines = lines.length - i;
    const remainingChunks = count - chunks.length;
    const line = lines[i];
    current.push(line);
    chars += line.length;
    if (chunks.length < count - 1 && chars >= target && remainingLines > remainingChunks) {
      chunks.push(current.join('\n'));
      current = [];
      chars = 0;
    }
  }
  if (current.length) chunks.push(current.join('\n'));
  while (chunks.length < count) chunks.push('');
  return chunks.slice(0, count);
}

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * bitsPerSample / 8;
  const blockAlign = channels * bitsPerSample / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

async function geminiTts(transcript, attempt = 1) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const directorPrompt = `Synthesize speech only. Do not read these instructions aloud.\n\nAUDIO PROFILE: The Bobert Podcast, a polished but loose morning-drive show between two longtime friends. It should feel spontaneous and human, not like two narrators taking turns. Use natural timing, short reactions, imperfect conversational rhythm, occasional overlaps implied by quick delivery, restrained laughter, sarcasm, sighs and changes in intensity. No exaggerated radio-announcer voice.\n\nBob: calm, street-smart, factual, dry sense of humour, relaxed Canadian host energy. He keeps the facts straight and reins Bert back in.\nBert: quicker, louder, emotional and unapologetic. He reacts, mocks bad decisions, gets worked up about sports and absurd stories, and occasionally launches into short rants. He is funny rather than cruel.\n\nKeep the two voices consistent across the entire excerpt. Read the speaker-labelled transcript naturally. Treat bracketed tags such as [laughs], [sarcastic], [sighs], [excited], [deadpan] and [whispers] as acting direction rather than spoken words.\n\nTRANSCRIPT BEGINS:\n${transcript}`;

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: directorPrompt }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              { speaker: 'Bob', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } },
              { speaker: 'Bert', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } }
            ]
          }
        }
      }
    })
  });

  if (!r.ok) {
    const detail = await r.text();
    if (attempt < 3 && (r.status >= 500 || r.status === 429)) {
      await new Promise(resolve => setTimeout(resolve, attempt * 3000));
      return geminiTts(transcript, attempt + 1);
    }
    throw new Error(`Gemini TTS failed ${r.status}: ${detail.slice(0, 1200)}`);
  }
  const data = await r.json();
  const audioPart = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
  const b64 = audioPart?.inlineData?.data;
  if (!b64) {
    if (attempt < 3) return geminiTts(transcript, attempt + 1);
    throw new Error('Gemini TTS returned no audio');
  }
  return Buffer.from(b64, 'base64');
}

async function generateAudioPart(partIndex) {
  if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= PART_COUNT) throw new Error('Invalid part index');
  const dateKey = torontoDateKey();
  const script = await readBlobText(`scripts/${dateKey}.txt`);
  const chunks = splitTranscript(script, PART_COUNT);
  const transcript = chunks[partIndex];
  if (!transcript) throw new Error(`Transcript part ${partIndex + 1} is empty`);

  const pcm = await geminiTts(transcript);
  const wav = pcmToWav(pcm);
  const pathname = `audio/${dateKey}/part-${partIndex + 1}.wav`;
  const blob = await put(pathname, wav, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'audio/wav',
    cacheControlMaxAge: 86400,
    token: process.env.BLOB_READ_WRITE_TOKEN
  });
  return { date: dateKey, part: partIndex + 1, bytes: wav.length, url: blob.url };
}

module.exports = { PART_COUNT, torontoDateKey, readBlobText, splitTranscript, generateAudioPart };
