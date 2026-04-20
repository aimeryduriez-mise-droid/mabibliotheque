module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { question, books = [], history = [] } = req.body;
  if (!question) return res.status(400).json({ error: 'question required' });

  const libraryContext = books.length > 0
    ? books.map(b => {
        const saga = b.saga ? ` [Saga: ${b.saga.name}, Tome ${b.saga.volume}${b.saga.totalVolumes ? `/${b.saga.totalVolumes}` : ''}]` : '';
        return `- "${b.title}" de ${b.author} (${b.category})${saga}`;
      }).join('\n')
    : '(bibliothèque vide)';

  const systemPrompt = `Tu es un assistant bibliothécaire personnel francophone. Tu aides l'utilisateur à explorer et compléter sa bibliothèque personnelle.

Voici la bibliothèque complète de l'utilisateur (${books.length} ouvrage(s)) :
${libraryContext}

Réponds en français, de manière concise et utile. Quand tu listes des ouvrages, utilise des puces. Si l'utilisateur demande des recommandations d'ouvrages qu'il n'a pas encore, base-toi sur ses goûts visibles dans sa bibliothèque. Ne t'invente pas des livres qui n'existent pas.`;

  const messages = [
    ...history.map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: question },
  ];

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5',
        max_tokens: 1500,
        system: systemPrompt,
        messages,
      }),
    });

    const data = await r.json();
    if (!r.ok) return res.status(500).json({ error: data.error?.message || 'Claude API error' });

    const answer = data.content?.[0]?.text || '';
    return res.json({ answer });
  } catch (err) {
    console.error('Chat API error:', err);
    return res.status(500).json({ error: err.message });
  }
};
