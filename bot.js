// Bot Discord - Roblox + TikTok Username Checker
// Runtime: Node.js 18+
// Deps: discord.js v14, axios

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const ALLOWED_GUILD = process.env.ALLOWED_GUILD;

const activeJobs = new Map();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// ==========================================
// UTILS
// ==========================================
function formatNumber(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return n.toString();
}

// ==========================================
// ROBLOX API
// ==========================================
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
    return { code: response.data.code, message: response.data.message };
  } catch (err) {
    return { code: -1, message: err.response ? "API error: " + err.response.status : "Network error" };
  }
}

async function getRobloxUserId(username) {
  try {
    const res = await axios.post(
      "https://users.roblox.com/v1/usernames/users",
      { usernames: [username], excludeBannedUsers: false },
      { headers: { "Content-Type": "application/json" } }
    );
    return res.data?.data?.[0]?.id || null;
  } catch {
    return null;
  }
}

async function getRobloxAvatar(userId) {
  try {
    const res = await axios.get(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=420x420&format=Png&isCircular=false`
    );
    return res.data?.data?.[0]?.imageUrl || null;
  } catch {
    return null;
  }
}

async function checkBatchRoblox(usernames) {
  return Promise.all(usernames.map(async (username) => {
    const result = await checkRobloxUsername(username);
    return { username, result };
  }));
}

// ==========================================
// TIKTOK API
// ==========================================
async function checkTikTokUsername(username) {
  try {
    const res = await axios.get(
      `https://www.tiktok.com/api/user/detail/?uniqueId=${encodeURIComponent(username)}&aid=1988&app_language=en&device_platform=web_pc`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
          "Referer": "https://www.tiktok.com/",
          "Accept": "application/json",
        },
        timeout: 10000,
      }
    );

    const user = res.data?.userInfo?.user;
    const stats = res.data?.userInfo?.stats;

    if (!user) return { available: true };

    return {
      available: false,
      profile: {
        nickname: user.nickname || username,
        username: user.uniqueId || username,
        bio: user.signature || "",
        avatar: user.avatarMedium || user.avatarThumb || null,
        verified: user.verified || false,
        followers: stats?.followerCount ?? 0,
        following: stats?.followingCount ?? 0,
        likes: stats?.heartCount ?? 0,
        videos: stats?.videoCount ?? 0,
        private: user.privateAccount || false,
      },
    };
  } catch (err) {
    if (err.response?.status === 404) return { available: true };
    return { available: null, error: err.response?.status || "Network error" };
  }
}

async function checkBatchTikTok(usernames) {
  return Promise.all(usernames.map(async (username) => {
    const result = await checkTikTokUsername(username);
    return { username, result };
  }));
}

// ==========================================
// BOT READY
// ==========================================
client.once("ready", () => {
  console.log(`✅ Bot nyala sebagai ${client.user.tag}`);
});

// ==========================================
// ROBLOX - !cek single
// ==========================================
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!cek ")) return;

  const username = message.content.slice(5).trim();
  if (!username) return message.reply("❓ **Usage:** `!cek <username_roblox>`");

  if (username.length < 3 || username.length > 20) {
    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xff0000)
          .setTitle("❌ INVALID USERNAME")
          .setDescription(`**\`${username}\`**\nUsername harus 3–20 karakter.`)
          .setTimestamp(),
      ],
    });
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

    case 1: {
      const userId = await getRobloxUserId(username);
      const avatarUrl = userId ? await getRobloxAvatar(userId) : null;
      embed = new EmbedBuilder()
        .setColor(0xff3333)
        .setTitle("❌ INVALID USERNAME")
        .setDescription(`**\`${username}\`**\n🔒 **USERNAME TELAH DIGUNAKAN** — coba yang lain.`)
        .setFooter({ text: "Roblox Username Checker" })
        .setTimestamp();
      if (avatarUrl) embed.setThumbnail(avatarUrl);
      break;
    }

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

// ==========================================
// ROBLOX - !bulk
// ==========================================
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!bulk")) return;

  const guildId = message.guild.id;
  const jobKey = `roblox_${guildId}`;

  if (activeJobs.has(jobKey)) {
    return message.reply("⚠️ Masih ada bulk Roblox yang jalan. Tekan tombol **Stop** dulu.");
  }

  const attachment = message.attachments.first();
  if (!attachment || !attachment.name.endsWith(".txt")) {
    return message.reply("📎 Attach file `.txt` berisi daftar username (satu per baris).");
  }

  const fetchRes = await axios.get(attachment.url);
  const lines = fetchRes.data.split("\n").map(l => l.trim()).filter(Boolean);

  if (lines.length > 20000) return message.reply("❌ Maksimal 20.000 username per file.");

  const job = { stop: false };
  activeJobs.set(jobKey, job);

  const stopButton = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`stop_roblox_${guildId}`)
      .setLabel("⏹ Stop")
      .setStyle(ButtonStyle.Danger)
  );

  const processing = await message.reply({
    content: `🔍 Ngecek **${lines.length}** username Roblox... tunggu sebentar.`,
    components: [stopButton],
  });

  const available = [], taken = [], errors = [];
  const BATCH_SIZE = 10;
  let stopped = false;

  for (let i = 0; i < lines.length; i += BATCH_SIZE) {
    if (job.stop) { stopped = true; break; }

    const slice = lines.slice(i, i + BATCH_SIZE);
    const batch = slice.filter(u => u.length >= 3 && u.length <= 20);
    errors.push(...slice.filter(u => u.length < 3 || u.length > 20));

    const results = await checkBatchRoblox(batch);
    for (const { username, result } of results) {
      if (result.code === 0) available.push(username);
      else if (result.code === 1) taken.push(username);
      else errors.push(username);
    }

    if (i % 500 === 0 && i !== 0) {
      await processing.edit({
        content: `🔍 Progress: **${i}/${lines.length}** username dicek...`,
        components: [stopButton],
      });
    }

    await new Promise(r => setTimeout(r, 100));
  }

  activeJobs.delete(jobKey);

  const checkedCount = available.length + taken.length + errors.length;
  const output = [
    stopped
      ? `=== HASIL CEK USERNAME ROBLOX (DIHENTIKAN di ${checkedCount}/${lines.length}) ===`
      : `=== HASIL CEK USERNAME ROBLOX ===`,
    `Total dicek: ${checkedCount} | Tersedia: ${available.length} | Dipakai: ${taken.length} | Error: ${errors.length}`,
    ``, `✅ TERSEDIA (${available.length}):`, ...available,
    ``, `❌ DIPAKAI (${taken.length}):`, ...taken,
    ``, `⚠️ ERROR/INVALID (${errors.length}):`, ...errors,
  ].join("\n");

  const file = new AttachmentBuilder(Buffer.from(output, "utf-8"), { name: "hasil_cek_roblox.txt" });
  const statusMsg = stopped
    ? `🛑 Dihentikan di **${checkedCount}/${lines.length}**. Tersedia: **${available.length}** | Dipakai: **${taken.length}**`
    : `✅ Selesai! Tersedia: **${available.length}** | Dipakai: **${taken.length}**`;

  await processing.edit({ content: statusMsg, components: [], files: [file] });
});

// ==========================================
// TIKTOK - !tcek single
// ==========================================
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!tcek ")) return;

  const username = message.content.slice(6).trim();
  if (!username) return message.reply("❓ **Usage:** `!tcek <username_tiktok>`");

  const checking = await message.reply("🔍 Lagi ngecek TikTok...");
  const result = await checkTikTokUsername(username);

  let embed;
  if (result.available === true) {
    embed = new EmbedBuilder()
      .setColor(0x00ff88)
      .setTitle("✅ USERNAME TERSEDIA")
      .setDescription(`**\`@${username}\`**\n✨ **AVAILABLE** — belum ada yang pake di TikTok!`)
      .setFooter({ text: "TikTok Username Checker" })
      .setTimestamp();
  } else if (result.available === false) {
    const p = result.profile;
    embed = new EmbedBuilder()
      .setColor(0xff3333)
      .setTitle(`${p.verified ? "✅ " : ""}${p.nickname} ${p.private ? "🔒" : ""}`)
      .setURL(`https://www.tiktok.com/@${p.username}`)
      .setDescription(p.bio || "*No bio*")
      .addFields(
        { name: "👥 Followers", value: formatNumber(p.followers), inline: true },
        { name: "➡️ Following", value: formatNumber(p.following), inline: true },
        { name: "❤️ Total Likes", value: formatNumber(p.likes), inline: true },
        { name: "🎬 Videos", value: formatNumber(p.videos), inline: true },
        { name: "🔒 Private", value: p.private ? "Ya" : "Tidak", inline: true },
        { name: "✔️ Verified", value: p.verified ? "Ya" : "Tidak", inline: true },
      )
      .setThumbnail(p.avatar)
      .setFooter({ text: `@${p.username} • TikTok Username Checker` })
      .setTimestamp();
  } else {
    embed = new EmbedBuilder()
      .setColor(0x888888)
      .setTitle("⚠️ Error")
      .setDescription(`Gagal ngecek \`@${username}\`.\n\`${result.error}\``)
      .setTimestamp();
  }

  await checking.edit({ content: "", embeds: [embed] });
});

// ==========================================
// TIKTOK - !tbulk
// ==========================================
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!tbulk")) return;

  const guildId = message.guild.id;
  const jobKey = `tiktok_${guildId}`;

  if (activeJobs.has(jobKey)) {
    return message.reply("⚠️ Masih ada bulk TikTok yang jalan. Tekan tombol **Stop** dulu.");
  }

  const attachment = message.attachments.first();
  if (!attachment || !attachment.name.endsWith(".txt")) {
    return message.reply("📎 Attach file `.txt` berisi daftar username (satu per baris).");
  }

  const fetchRes = await axios.get(attachment.url);
  const lines = fetchRes.data.split("\n").map(l => l.trim()).filter(Boolean);

  if (lines.length > 5000) return message.reply("❌ Maksimal 5.000 username per file untuk TikTok.");

  const job = { stop: false };
  activeJobs.set(jobKey, job);

  const stopButton = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`stop_tiktok_${guildId}`)
      .setLabel("⏹ Stop")
      .setStyle(ButtonStyle.Danger)
  );

  const processing = await message.reply({
    content: `🔍 Ngecek **${lines.length}** username TikTok... tunggu sebentar.`,
    components: [stopButton],
  });

  const available = [], taken = [], errors = [];
  const BATCH_SIZE = 5;
  let stopped = false;

  for (let i = 0; i < lines.length; i += BATCH_SIZE) {
    if (job.stop) { stopped = true; break; }

    const batch = lines.slice(i, i + BATCH_SIZE);
    const results = await checkBatchTikTok(batch);

    for (const { username, result } of results) {
      if (result.available === true) available.push(username);
      else if (result.available === false) taken.push(username);
      else errors.push(username);
    }

    if (i % 100 === 0 && i !== 0) {
      await processing.edit({
        content: `🔍 Progress: **${i}/${lines.length}** username TikTok dicek...`,
        components: [stopButton],
      });
    }

    await new Promise(r => setTimeout(r, 500));
  }

  activeJobs.delete(jobKey);

  const checkedCount = available.length + taken.length + errors.length;
  const output = [
    stopped
      ? `=== HASIL CEK USERNAME TIKTOK (DIHENTIKAN di ${checkedCount}/${lines.length}) ===`
      : `=== HASIL CEK USERNAME TIKTOK ===`,
    `Total dicek: ${checkedCount} | Tersedia: ${available.length} | Dipakai: ${taken.length} | Error: ${errors.length}`,
    ``, `✅ TERSEDIA (${available.length}):`, ...available,
    ``, `❌ DIPAKAI (${taken.length}):`, ...taken,
    ``, `⚠️ ERROR/INVALID (${errors.length}):`, ...errors,
  ].join("\n");

  const file = new AttachmentBuilder(Buffer.from(output, "utf-8"), { name: "hasil_cek_tiktok.txt" });
  const statusMsg = stopped
    ? `🛑 Dihentikan di **${checkedCount}/${lines.length}**. Tersedia: **${available.length}** | Dipakai: **${taken.length}**`
    : `✅ Selesai! Tersedia: **${available.length}** | Dipakai: **${taken.length}**`;

  await processing.edit({ content: statusMsg, components: [], files: [file] });
});

// ==========================================
// BUTTON HANDLER
// ==========================================
client.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton()) return;

  const guildId = interaction.guildId;
  let jobKey = null;

  if (interaction.customId === `stop_roblox_${guildId}`) jobKey = `roblox_${guildId}`;
  if (interaction.customId === `stop_tiktok_${guildId}`) jobKey = `tiktok_${guildId}`;

  if (!jobKey) return;

  const job = activeJobs.get(jobKey);
  if (!job) {
    return interaction.reply({ content: "⚠️ Ga ada proses yang lagi jalan.", ephemeral: true });
  }

  job.stop = true;
  await interaction.reply({ content: "🛑 Stop dikirim — nunggu batch ini kelar lalu berhenti.", ephemeral: true });
});

client.login(TOKEN);
