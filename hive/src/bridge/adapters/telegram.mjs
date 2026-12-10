// Telegram adapter: Bot API long polling, no extra dependency.
// Env: TELEGRAM_BOT_TOKEN
export function telegramAdapter({ token = process.env.TELEGRAM_BOT_TOKEN } = {}) {
  if (!token) throw new Error('set TELEGRAM_BOT_TOKEN');
  const api = (method, body) => fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());

  let stopped = false;
  return {
    name: 'telegram',
    async send(chatId, text) {
      await api('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true });
    },
    async start(onMessage) {
      let offset = 0;
      while (!stopped) {
        try {
          const res = await api('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
          for (const u of res.result || []) {
            offset = u.update_id + 1;
            const m = u.message;
            if (m?.text) onMessage({ chatId: m.chat.id, userId: m.from?.id, text: m.text });
          }
        } catch (err) {
          console.error('telegram poll failed:', err.message);
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
    },
    stop() { stopped = true; },
  };
}
