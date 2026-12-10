// Slack adapter: Socket Mode through @slack/bolt (optional dependency).
// Env: SLACK_BOT_TOKEN (xoxb-), SLACK_APP_TOKEN (xapp-, connections:write)
export async function slackAdapter() {
  const { SLACK_BOT_TOKEN, SLACK_APP_TOKEN } = process.env;
  if (!SLACK_BOT_TOKEN || !SLACK_APP_TOKEN) throw new Error('set SLACK_BOT_TOKEN and SLACK_APP_TOKEN');
  const { App } = await import('@slack/bolt');
  const app = new App({ token: SLACK_BOT_TOKEN, appToken: SLACK_APP_TOKEN, socketMode: true });
  return {
    name: 'slack',
    async send(chatId, text) {
      await app.client.chat.postMessage({ channel: chatId, text });
    },
    async start(onMessage) {
      // Slack mentions arrive as "<@BOTID> text"; strip the bot mention.
      app.message(async ({ message }) => {
        if (message.subtype || !message.text) return;
        const text = message.text.replace(/^<@[A-Z0-9]+>\s*/, '');
        onMessage({ chatId: message.channel, userId: message.user, text });
      });
      await app.start();
    },
    stop() { return app.stop(); },
  };
}
