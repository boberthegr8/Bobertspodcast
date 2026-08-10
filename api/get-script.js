const { readBlobText, torontoDateKey } = require('../lib/podcast');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const todayKey = torontoDateKey();
  try {
    const script = await readBlobText(`scripts/${todayKey}.txt`);
    return res.status(200).json({ available: true, date: todayKey, script });
  } catch (err) {
    return res.status(200).json({ available: false, date: todayKey, message: 'No script yet for today.' });
  }
};
