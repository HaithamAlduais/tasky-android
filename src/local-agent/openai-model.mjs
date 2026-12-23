// The desktop model: Gemma 4 served by llama.cpp's llama-server (OpenAI-compatible, tools via --jinja) on 127.0.0.1.
export function createOpenAIModel({ url = 'http://127.0.0.1:8681', model = 'gemma-4-e4b', temperature = 0.2, thinking = false, fetchImpl = globalThis.fetch } = {}) {
  return {
    async complete({ messages, tools, signal }) {
      const response = await fetchImpl(`${url}/v1/chat/completions`, {
        method: 'POST', signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', temperature, stream: false, ...(thinking && { chat_template_kwargs: { enable_thinking: true } }) }),
      });
      if (!response.ok) throw new Error(`النموذج المحلي رد بخطأ ${response.status}: ${(await response.text()).slice(0, 300)}`);
      const body = await response.json();
      const message = body.choices?.[0]?.message ?? {};
      return {
        content: message.content ?? '',
        toolCalls: (message.tool_calls ?? []).map((call, index) => ({ id: call.id || `call-${index}`, name: call.function?.name, arguments: call.function?.arguments })),
        usage: body.usage, timings: body.timings,
      };
    },
  };
}
