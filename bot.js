// Bot Discord - Roblox Username Checker
// Runtime: Node.js 18+
// Deps: discord.js v14, axios
// Install: npm install discord.js axios

const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;       // <-- ganti ini
const PREFIX = "!cek";
const ALLOWED_GUILD = process.env.ALLOWED_GUILD; // <-- ganti ini

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

async function checkRobloxUsername(username) {
  try {
    const response = await axios.get(
      `https://auth.roblox.com/v1/usernames/validate?username=${encodeURIComponent(username)}&birthday=1990-01-01&context=Signup`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
          "Accept": "application/json",
        },
      }
    );
    const code = response.data.code;
    return { code, message: response.data.message };
  } catch (err) {
    if (err.response) {
      return { code: -1, message: "API error: " + err.response.status };
    }
    return { code: -1, message: "Network error" };
  }
}


client.once("ready", () => {
  console.log(`✅ Bot nyala sebagai ${client.user.tag}`);
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const username = args[0];

  if (!username) {
    return message.reply("❓ **Usage:** `!cek <username_roblox>`");
  }

  if (username.length < 3 || username.length > 20) {
    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle("❌ INVALID USERNAME")
      .setDescription(`**\`${username}\`**\nUsername harus 3–20 karakter.`)
      .setTimestamp();
    return message.reply({ embeds: [embed] });
  }

  const checking = await message.reply("🔍 Lagi ngecek...");

  const result = await checkRobloxUsername(username);

  let embed;

  switch (result.code) {
    case 0:
      embed = new EmbedBuilder()
        .setColor(0x00ff88)
        .setTitle("✅ VALID USN")
        .setDescription(
          `**\`${username}\`**\n✨ **USN TERSEDIA** — belum ada yang pake!`
        )
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;

    case 1:
      embed = new EmbedBuilder()
        .setColor(0xff3333)
        .setTitle("❌ INVALID USERNAME")
        .setDescription(
          `**\`${username}\`**\n🔒 **USERNAME TELAH DIGUNAKAN** — coba yang lain.`
        )
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;

    case 2:
      embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle("⚠️ INVALID USERNAME")
        .setDescription(
          `**\`${username}\`**\nUsername ini difilter sama Roblox.`
        )
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;

    case 3:
      embed = new EmbedBuilder()
        .setColor(0xff0000)
        .setTitle("❌ INVALID USERNAME")
        .setDescription(
          `**\`${username}\`**\nFormat salah — cuma boleh huruf, angka, underscore.`
        )
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;

    default:
      embed = new EmbedBuilder()
        .setColor(0x888888)
        .setTitle("⚠️ Error")
        .setDescription(`Gagal ngecek \`${username}\`.\n\`${result.message}\``)
        .setTimestamp();
  }

  await checking.edit({ content: "", embeds: [embed] });
});

client.login(TOKEN);
