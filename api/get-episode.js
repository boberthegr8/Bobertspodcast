const { head } = require('@vercel/blob');
const { PART_COUNT, torontoDateKey } = require('../lib/podcast');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const date = torontoDateKey();
  const parts = await Promise.all(Array.from({ length: PART_COUNT }, async (_, i) => {
    const pathname = `audio/${date}/part-${i + 1}.wav`;
    try {
      const meta = await head(pathname, { token: process.env.BLOB_READ_WRITE_TOKEN });
      return { part: i + 1, url: meta.url, size: meta.size || null };
    } catch (_) {
      return null;
    }
  }));
  const ready = parts.filter(Boolean);
  return res.status(200).json({
    available: ready.length === PART_COUNT,
    date,
    title: `The Bobert Podcast • ${date}`,
    hosts: ['Bob', 'Bert'],
    expectedMinutes: 45,
    readyParts: ready.length,
    totalParts: PART_COUNT,
    parts: ready
  });
};
