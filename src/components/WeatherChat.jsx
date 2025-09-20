import React, { useEffect, useRef, useState } from 'react';

const ENDPOINT = import.meta.env.VITE_WEATHER_AGENT_URL ||
  'https://millions-screeching-vultur.mastra.cloud/api/agents/weatherAgent/stream';

function makePayload(userMessage) {
  return {
    messages: [
      {
        role: 'user',
        content: userMessage,
      },
    ],
    runId: 'weatherAgent',
    maxRetries: 2,
    maxSteps: 5,
    temperature: 0.5,
    topP: 1,
    runtimeContext: {},
    threadId: 2,
    resourceId: 'weatherAgent',
  };
}

export default function WeatherChat() {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState(null);

  const abortRef = useRef(null);
  const listRef = useRef(null);
  const streamBufferRef = useRef('');

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  function pushMessage(msg) {
    setMessages((prev) => [...prev, msg]);
  }

  async function handleSend(e) {
    e && e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput('');
    setError(null);

    const userMsg = { id: Date.now(), role: 'user', content: text };
    pushMessage(userMsg);

    const assistantPlaceholder = { id: Date.now() + 1, role: 'assistant', content: '', streaming: true };
    pushMessage(assistantPlaceholder);

    await streamFromApi(text, assistantPlaceholder.id);
  }

  async function streamFromApi(userText, assistantId) {
    if (isStreaming) return;
    setIsStreaming(true);
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;
    streamBufferRef.current = '';

    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-mastra-dev-playground': 'true',
        },
        body: JSON.stringify(makePayload(userText)),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Server returned ${res.status} ${res.statusText}`);
      }

      if (!res.body) {
        const text = await res.text();
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: text, streaming: false } : m)));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: readDone } = await reader.read();
        done = readDone;
        if (value) {
          const chunk = decoder.decode(value, { stream: true });

          streamBufferRef.current += chunk;
          const lines = streamBufferRef.current.split(/\r?\n/);
          streamBufferRef.current = lines.pop() ?? '';

          let visibleText = '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;

            const sseMatch = line.startsWith('data:') ? line.slice(5).trim() : null;
            const payload = sseMatch ?? line;

            if (/^[faed]:/i.test(payload)) {
              continue;
            }
            
            if (/^[faed]:/i.test(payload)) {
              continue;
            }

            const tokenMatch = payload.match(/^(\d+):\s*(.+)$/);
            if (tokenMatch) {
              const right = tokenMatch[2];
              try {
                const piece = JSON.parse(right);
                if (typeof piece === 'string') {
                  visibleText += piece;
                }
              } catch {
                visibleText += right.replace(/^"|"$/g, '');
              }
              continue;
            }

            if (!/^\{.*\}$/.test(payload)) {
              visibleText += payload + '\n';
            }
          }

          if (visibleText) {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + visibleText, streaming: !done } : m))
            );
          }
        }
      }

      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)));
    } catch (err) {
      if (err.name === 'AbortError') {
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)));
      } else {
        console.error(err);
        setError(err.message || 'Unknown error');
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + '\n\n[Error receiving stream]', streaming: false } : m)));
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      if (streamBufferRef.current) {
        const leftover = streamBufferRef.current;
        streamBufferRef.current = '';
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + leftover } : m)));
      }
    }
  }

  function stopStreaming() {
    if (abortRef.current) abortRef.current.abort();
  }

  return (
    <div className="min-h-screen bg-white">
      <main
        ref={listRef}
        className="px-4 pt-6 pb-[200px]"
        style={{
          minHeight: 320,
          width: '720px',
          marginLeft: 'calc(50% - 360px + 37.5px)',
        }}
        aria-live="polite"
      >
        <ul className="space-y-12">
          {messages.map((m, idx) => {
            const prevRole = idx > 0 ? messages[idx - 1].role : null;
            const crossRoleGap = prevRole && prevRole !== m.role ? 'mt-64' : '';
            return (
            <li key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'} ${crossRoleGap}`}>
              <div
                className={`${
                  m.role === 'user'
                    ? 'inline-flex max-w-[520px] min-h-[48px] px-8 py-4 items-center bg-[#F5F5F5] text-[#111111] rounded-tl-[12px] rounded-tr-[4px] rounded-br-[12px] rounded-bl-[12px] shadow-sm break-words'
                    : 'max-w-[85%] px-4 py-2 bg-gray-100 text-gray-900 rounded-2xl rounded-bl-md text-[16px] leading-[150%]'
                } ${prevRole && prevRole !== m.role ? 'mt-64' : ''}`}
              >
                <div
                  className={`whitespace-pre-wrap ${m.role === 'user' ? 'text-[16px] leading-[150%] max-w-[480px]' : 'leading-6'}`}
                  style={
                    m.role === 'user'
                      ? { fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"' }
                      : { fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"' }
                  }
                >
                  {m.content}
                </div>
                {m.streaming && (
                  <div className={`mt-1 text-[16px] leading-[150%] ${m.role === 'user' ? 'text-gray-400' : 'text-gray-500'}`} style={{ fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"' }}>
                    typing…
                  </div>
                )}
              </div>
            </li>
          )})}

        </ul>

        {error && <div className="mt-4 text-[16px] leading-[150%] text-red-600" style={{ fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"' }}>Error: {error}</div>}
      </main>

      {!input.trim() && !isStreaming && (
        <div
          className="fixed flex flex-col gap-2 items-end"
          style={{
            width: '720px',
            left: 'calc(50% - 360px + 37.5px)',
            bottom: '160px',
            zIndex: 1,
          }}
        >
          {[
            "What's the weather in Mumbai?",
            'Is it going to rain in Delhi today?',
            'Give me a 3-day forecast for Bangalore',
          ].map((s, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setInput(s)}
              className="inline-flex max-w-[520px] min-h-[48px] px-10 py-5 items-center text-[#111111] rounded-tl-[12px] rounded-tr-[4px] rounded-br-[12px] rounded-bl-[12px] shadow-sm break-words hover:opacity-100 transition-all duration-200 cursor-pointer text-[16px] leading-[150%] max-w-[480px]"
              style={{ 
                background: '#F5F5F5', 
                backdropFilter: 'saturate(100%) blur(0px)',
                fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"'
              }}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={handleSend}
        className="fixed"
        role="search"
        aria-label="Ask about weather"
        style={{
          width: '720px',
          height: '112px',
          left: 'calc(50% - 360px + 37.5px)',
          bottom: '32px',
          zIndex: 1,
        }}
      >
        <div
          className="w-full h-full bg-white flex items-end gap-2"
          style={{
            borderRadius: '16px',
            border: '1px solid #E4E4E7',
            padding: '12px',
            boxShadow: '0px 4px 6px -2px #0000000D, 0px 10px 15px -3px #0000001A',
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message…"
            className="flex-1 resize-none px-3 py-3 rounded-xl outline-none placeholder:text-gray-400 h-[72px] border-0 focus:ring-0 text-[16px] leading-[150%]"
            style={{ fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"' }}
          />

          <div className="pl-2 pr-1 pb-1">
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                className="h-10 w-10 grid place-items-center disabled:opacity-50 bg-[#0A0A0A] text-white rounded-[10.91px] px-[7.27px] py-[7.27px]"
                aria-label="Stop streaming"
              >
                <svg viewBox="0 0 20 20" fill="#FAFAFA" className="h-[18px] w-[18px]">
                  <rect x="5" y="5" width="10" height="10" rx="1" />
                </svg>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="h-10 w-10 grid place-items-center bg-[#0A0A0A] text-white rounded-[10.91px] px-[7.27px] py-[7.27px]"
                aria-label="Send"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-[18px] w-[18px]"
                  aria-hidden="true"
                >
                  <path
                    d="M1.45459 1.45459H10.5455M10.5455 1.45459V10.5455M10.5455 1.45459L1.45459 10.5455"
                    stroke="#FAFAFA"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
