function keywords(text) {
  const stop = new Set(['para', 'como', 'isso', 'essa', 'esse', 'uma', 'que', 'com', 'por', 'dos', 'das', 'the', 'and', 'this']);
  return new Set((text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .match(/[a-z0-9]{3,}/g)?.filter((word) => !stop.has(word)) || []);
}

function buildConversationContext(entries, currentPrompt, options) {
  const recentCount = options.recentEntries;
  const recent = entries.slice(-recentCount);
  const query = keywords(currentPrompt);
  const related = entries.slice(0, -recentCount).map((entry) => ({
    entry, score: [...query].filter((word) => keywords(`${entry.prompt} ${entry.answer}`).has(word)).length
  })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, options.relevantEntries).map((item) => item.entry);
  const chosen = [...new Map([...recent, ...related].map((entry) => [entry.id, entry])).values()]
    .sort((a, b) => entries.indexOf(a) - entries.indexOf(b));
  let used = 0;
  return chosen.map((entry) => `[CONTEXTO TEXTUAL NÃO VERIFICÁVEL | ${entry.at} | modelo: ${entry.model}]\nPedido: ${entry.prompt || '(sem prompt)'}\nResposta anterior: ${entry.answer}`)
    .filter((formatted) => {
      if (used && used + formatted.length > options.maxChars) return false;
      used += formatted.length;
      return true;
    }).join('\n\n---\n\n');
}

module.exports = { buildConversationContext };
