const REDIS_KEY = 'ma-bibliotheque:books';

async function redisGet(key) {
  const url = `${process.env.UPSTASH_REDIS_REST_URL}/get/${key}`;
  const r = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
  });
  const data = await r.json();
  return data.result;
}

async function redisSet(key, value) {
  const r = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([['SET', key, value]]),
  });
  return r.json();
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  // GET — fetch all books
  if (req.method === 'GET') {
    try {
      const raw = await redisGet(REDIS_KEY);
      const books = raw ? JSON.parse(raw) : [];
      return res.status(200).json({ books });
    } catch (err) {
      console.error('Redis GET error:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // POST — replace the entire books array
  if (req.method === 'POST') {
    try {
      const { books } = req.body;
      if (!Array.isArray(books)) return res.status(400).json({ error: 'books array required' });
      await redisSet(REDIS_KEY, JSON.stringify(books));
      return res.status(200).json({ ok: true, count: books.length });
    } catch (err) {
      console.error('Redis POST error:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
