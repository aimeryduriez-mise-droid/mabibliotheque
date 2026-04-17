module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { imageBase64, mediaType = 'image/jpeg' } = req.body;
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 required' });

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5',
        max_tokens: 2000,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: mediaType, data: imageBase64 },
            },
            {
              type: 'text',
              text: `Analyse cette photo de bibliothèque avec soin.
Identifie TOUS les ouvrages visibles (livres, BD, comics, mangas), même partiellement visibles.
Pour chaque ouvrage, fournis:
- title: le titre exact (lis attentivement les tranches)
- author: l'auteur si visible, sinon null
- category: "livre", "bd", "comic" ou "manga"

Réponds UNIQUEMENT avec un objet JSON valide, sans texte avant ou après, sans backticks:
{"books": [{"title": "...", "author": "...", "category": "..."}]}`,
            },
          ],
        }],
      }),
    });

    const data = await response.json();
    if (!response.ok) return res.status(500).json({ error: data.error?.message || 'Claude API error' });

    const text = data.content?.[0]?.text || '';

    // Extract JSON robustly
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
      else return res.status(500).json({ error: 'Unable to parse response', raw: text });
    }

    return res.json(parsed);
  } catch (err) {
    console.error('Vision API error:', err);
    return res.status(500).json({ error: err.message });
  }
};
