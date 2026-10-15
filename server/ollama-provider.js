function makeOllamaGenerateRequest({ model, system, prompt, images, numCtx, numPredict, numThread }) {
  return {
    model,
    system,
    prompt,
    images,
    stream: true,
    // Qwen can spend the response budget in its hidden thinking channel.
    think: false,
    keep_alive: '30m',
    options: {
      num_ctx: numCtx,
      num_predict: numPredict,
      temperature: 0.1,
      top_p: 0.9,
      ...(numThread ? { num_thread: numThread } : {})
    }
  };
}

module.exports = { makeOllamaGenerateRequest };
