// Discord adapter through discord.js (optional dependency).
// Env: DISCORD_BOT_TOKEN. Enable the Message Content intent for the bot.
export async function discordAdapter() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error('set DISCORD_BOT_TOKEN');
  const { Client, GatewayIntentBits } = await import('discord.js');
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages] });
  return {
    name: 'discord',
    async send(chatId, text) {
      const ch = await client.channels.fetch(chatId);
      await ch.send(text);
    },
    async start(onMessage) {
      client.on('messageCreate', (m) => {
        if (m.author.bot || !m.content) return;
        onMessage({ chatId: m.channelId, userId: m.author.id, text: m.content.replace(/^<@!?\d+>\s*/, '') });
      });
      await client.login(token);
    },
    stop() { return client.destroy(); },
  };
}
