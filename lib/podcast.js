const { head, put } = require('@vercel/blob');
const lameModule = require('@breezystack/lamejs');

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

function pcmToMp3(pcmBuffer) {
  const lame = lameModule.Mp3Encoder ? lameModule : (lameModule.default || lameModule);
  if (!lame.Mp3Encoder) throw new Error('MP3 encoder unavailable');
  const samples = new Int16Array(Math.floor(pcmBuffer.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = pcmBuffer.readInt16LE(i * 2);

  const encoder = new lame.Mp3Encoder(1, 24000, 64);
  const blocks = [];
  const blockSize = 1152;
  for (let i = 0; i < samples.length; i += blockSize) {
    const encoded = encoder.encodeBuffer(samples.subarray(i, Math.min(i + blockSize, samples.length)));
    if (encoded.length) blocks.push(Buffer.from(encoded));
  }
  const tail = encoder.flush();
  if (tail.length) blocks.push(Buffer.from(tail));
  return Buffer.concat(blocks);
}

async function geminiTts(transcript, attempt = 1) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const directorPrompt = `Synthesize speech only. Do not read these instructions aloud.\n\nAUDIO PROFILE: A polished, natural morning-drive podcast between two longtime friends. It should feel spontaneous and human rather than like text-to-speech. Natural timing, tiny pauses, dry reactions and occasional restrained laughter are welcome. Avoid exaggerated announcer voices.\n\nBob: calm, knowledgeable, dry sense of humour, relaxed Canadian radio-host energy.\nBert: quicker, upbeat and curious, lightly sarcastic, comfortable interrupting with short reactions.\n\nKeep the two voices consistent. Read the speaker-labelled transcript exactly, treating bracketed audio tags such as [laughs], [sarcastic], [sighs] and [whispers] as performance direction rather than spoken words.\n\nTRANSCRIPT BEGINS:\n${transcript}`;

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
      await new Promise(resolve => setTimeout(resolve, attempt * 2500));
      return geminiTts(transcript, attempt + 1);
    }
    throw new Error(`Gemini TTS failed ${r.status}: ${detail.slice(0, 1200)}`);
  }
  const data = await r.json();
  const b64 = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData?.data;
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
  const mp3 = pcmToMp3(pcm);
  const pathname = `audio/${dateKey}/part-${partIndex + 1}.mp3`;
  const blob = await put(pathname, mp3, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'audio/mpeg',
    cacheControlMaxAge: 86400,
    token: process.env.BLOB_READ_WRITE_TOKEN
  });
  return { date: dateKey, part: partIndex + 1, bytes: mp3.length, url: blob.url };
}

module.exports = { PART_COUNT, torontoDateKey, readBlobText, splitTranscript, generateAudioPart };
