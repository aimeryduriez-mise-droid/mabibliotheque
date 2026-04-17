// Volume patterns to detect saga membership
const VOLUME_PATTERNS = [
  /\btome\s+(\d+)/i,
  /\bt\.\s*(\d+)/i,
  /\bvol(?:ume)?\.?\s*(\d+)/i,
  /\b#\s*(\d+)\b/,
  /\((\d+)\)\s*$/,
  /\s[-–]\s*(\d+)\s*$/,
  /\bn°\s*(\d+)/i,
];

function parseSagaFromTitle(title) {
  for (const re of VOLUME_PATTERNS) {
    const m = title?.match(re);
    if (m) {
      const vol = parseInt(m[1]);
      const baseName = title.replace(re, '').replace(/[-–:,\s]+$/, '').trim();
      return { name: baseName || title, volume: vol, totalVolumes: null };
    }
  }
  return null;
}

function parseBook(item, originalCategory) {
  const info = item.volumeInfo || {};
  const title = info.title || '';
  const author = (info.authors || []).join(', ') || null;

  // Cover image (prefer larger, force HTTPS)
  const rawCover = info.imageLinks?.thumbnail
    || info.imageLinks?.smallThumbnail
    || null;
  const cover = rawCover ? rawCover.replace('http:', 'https:').replace('&edge=curl', '') : null;

  // Saga detection: seriesInfo first, then title parsing
  let saga = null;
  if (info.seriesInfo?.volumeSeries?.length > 0) {
    const series = info.seriesInfo.volumeSeries[0];
    const vol = parseFloat(info.seriesInfo.bookDisplayNumber);
    if (!isNaN(vol)) {
      saga = {
        name: info.seriesInfo.shortSeriesBookTitle || title,
        volume: vol,
        totalVolumes: null,
      };
    }
  }
  if (!saga) saga = parseSagaFromTitle(title);

  return {
    title: title || 'Titre inconnu',
    author: author || 'Auteur inconnu',
    category: originalCategory || 'livre',
    cover,
    summary: info.description || null,
    saga,
    googleBooksId: item.id || null,
    publishedDate: info.publishedDate || null,
    pageCount: info.pageCount || null,
    language: info.language || null,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { title, author, category } = req.query;
  if (!title) return res.status(400).json({ error: 'title required' });

  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  const keyParam = apiKey ? `&key=${apiKey}` : '';

  // Build query - try with author first, fallback without
  const queries = [
    author ? `intitle:${title}+inauthor:${author}` : `intitle:${title}`,
    title, // broader fallback
  ];

  for (const q of queries) {
    try {
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5&langRestrict=fr${keyParam}`;
      const r = await fetch(url);
      const data = await r.json();

      if (data.items?.length > 0) {
        const books = data.items.map(item => parseBook(item, category || 'livre'));
        return res.json({ books, query: q });
      }
    } catch (err) {
      console.error('Google Books error:', err);
    }
  }

  // No results
  return res.json({ books: [], query: title });
};
