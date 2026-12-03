// Bot Discord - Roblox Username Checker
// Runtime: Node.js 18+
// Deps: discord.js v14, axios

const { Client, GatewayIntentBits, EmbedBuilder, AttachmentBuilder } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!cek";
const ALLOWED_GUILD = process.env.ALLOWED_GUILD;

// --- Stop flag per guild ---
const stopFlags = new Map(); // guildId -> boolean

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

async function checkBatch(usernames) {
  return Promise.all(usernames.map(async (username) => {
    const result = await checkRobloxUsername(username);
    return { username, result };
  }));
}

client.once("ready", () => {
  console.log(`✅ Bot nyala sebagai ${client.user.tag}`);
});

// --- !stop ---
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (message.content.trim() !== "!stop") return;

  const guildId = message.guild.id;
  if (!stopFlags.get(guildId)) {
    return message.reply("⚠️ Ga ada proses bulk yang lagi jalan.");
  }

  stopFlags.set(guildId, true);
  message.reply("🛑 Stop dikirim — proses akan berhenti setelah batch ini selesai.");
});

// --- !cek single ---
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
        .setDescription(`**\`${username}\`**\n✨ **USN TERSEDIA** — belum ada yang pake!`)
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;
    case 1:
      embed = new EmbedBuilder()
        .setColor(0xff3333)
        .setTitle("❌ INVALID USERNAME")
        .setDescription(`**\`${username}\`**\n🔒 **USERNAME TELAH DIGUNAKAN** — coba yang lain.`)
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;
    case 2:
      embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle("⚠️ INVALID USERNAME")
        .setDescription(`**\`${username}\`**\nUsername ini difilter sama Roblox.`)
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      break;
    case 3:
      embed = new EmbedBuilder()
        .setColor(0xff0000)
        .setTitle("❌ INVALID USERNAME")
        .setDescription(`**\`${username}\`**\nFormat salah — cuma boleh huruf, angka, underscore.`)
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

// --- !bulk dengan stop support ---
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!bulk")) return;

  const guildId = message.guild.id;

  const attachment = message.attachments.first();
  if (!attachment || !attachment.name.endsWith(".txt")) {
    return message.reply("📎 Attach file `.txt` berisi daftar username (satu per baris).");
  }

  const fetchRes = await axios.get(attachment.url);
  const lines = fetchRes.data.split("\n").map(l => l.trim()).filter(Boolean);

  if (lines.length > 20000) {
    return message.reply("❌ Maksimal 20.000 username per file.");
  }

  // reset flag sebelum mulai
  stopFlags.set(guildId, false);

  const processing = await message.reply(
    `🔍 Ngecek **${lines.length}** username dengan 10 paralel... tunggu sebentar.\nKetik \`!stop\` untuk menghentikan.`
  );

  const available = [];
  const taken = [];
  const errors = [];
  const BATCH_SIZE = 10;
  let stopped = false;

  for (let i = 0; i < lines.length; i += BATCH_SIZE) {
    // cek flag tiap batch
    if (stopFlags.get(guildId)) {
      stopped = true;
      break;
    }

    const batch = lines.slice(i, i + BATCH_SIZE).filter(u => u.length >= 3 && u.length <= 20);
    const invalid = lines.slice(i, i + BATCH_SIZE).filter(u => u.length < 3 || u.length > 20);
    errors.push(...invalid);

    const results = await checkBatch(batch);
    for (const { username, result } of results) {
      if (result.code === 0) available.push(username);
      else if (result.code === 1) taken.push(username);
      else errors.push(username);
    }

    if (i % 500 === 0 && i !== 0) {
      await processing.edit(
        `🔍 Progress: **${i}/${lines.length}** username dicek...\nKetik \`!stop\` untuk menghentikan.`
      );
    }

    await new Promise(r => setTimeout(r, 100));
  }

  // cleanup flag
  stopFlags.delete(guildId);

  const checkedCount = available.length + taken.length + errors.length;
  const output = [
    stopped
      ? `=== HASIL CEK USERNAME ROBLOX (DIHENTIKAN di ${checkedCount}/${lines.length}) ===`
      : `=== HASIL CEK USERNAME ROBLOX ===`,
    `Total dicek: ${checkedCount} | Tersedia: ${available.length} | Dipakai: ${taken.length} | Error: ${errors.length}`,
    ``,
    `✅ TERSEDIA (${available.length}):`,
    ...available,
    ``,
    `❌ DIPAKAI (${taken.length}):`,
    ...taken,
    ``,
    `⚠️ ERROR/INVALID (${errors.length}):`,
    ...errors,
  ].join("\n");

  const buffer = Buffer.from(output, "utf-8");
  const file = new AttachmentBuilder(buffer, { name: "hasil_cek.txt" });

  const statusMsg = stopped
    ? `🛑 Dihentikan di **${checkedCount}/${lines.length}**. Tersedia: **${available.length}** | Dipakai: **${taken.length}**`
    : `✅ Selesai! Tersedia: **${available.length}** | Dipakai: **${taken.length}**`;

  await processing.edit({ content: statusMsg, files: [file] });
});

client.login(TOKEN);
