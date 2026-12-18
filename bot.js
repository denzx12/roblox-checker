const { Client, GatewayIntentBits, EmbedBuilder, Collection } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// Kalau TARGET_CHANNEL_ID di Railway diisi, kirim ke situ.
// Kalau dikosongin, bot kirim ke channel yang sama tempat !bulk diketik.
const TARGET_CHANNEL_ID = process.env.TARGET_CHANNEL_ID ? process.env.TARGET_CHANNEL_ID.trim() : null;
const ALLOWED_GUILD = process.env.ALLOWED_GUILD ? process.env.ALLOWED_GUILD.trim() : null;

const cooldowns = new Collection();
const COOLDOWN_TIME = 15000;
const activeJobs = new Collection();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

function formatNumber(num) {
  if (typeof num !== "number") return "N/A";
  return num.toLocaleString("id-ID");
}

async function getCount(url) {
  try {
    const response = await axios.get(url, { timeout: 15000 });
    return response.data.count || null;
  } catch {
    return null;
  }
}

// === AMBIL AVATAR: full -> bust -> headshot, retry kalau Pending ===
async function fetchAvatar(userId, retries = 6) {
  const endpoints = [
    "https://thumbnails.roblox.com/v1/users/avatar",
    "https://thumbnails.roblox.com/v1/users/avatar-bust",
    "https://thumbnails.roblox.com/v1/users/avatar-headshot"
  ];

  for (let attempt = 0; attempt < retries; attempt++) {
    for (const url of endpoints) {
      try {
        const res = await axios.get(url, {
          params: {
            userIds: userId,
            size: "420x420",
            format: "Png",
            isCircular: false
          },
          timeout: 15000
        });

        const data = res.data.data?.[0];
        if (data && data.state === "Completed" && data.imageUrl) {
          return data.imageUrl;
        }
      } catch {}
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  return null;
}

async function checkRobloxFull(username) {
  const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
    usernames: [username],
    excludeBannedUsers: false
  }, { timeout: 15000 });

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;

  let profile;
  try {
    profile = (await axios.get(`https://users.roblox.com/v1/users/${userId}`, { timeout: 15000 })).data;
  } catch {
    profile = (await axios.get(`https://users.roproxy.com/v1/users/${userId}`, { timeout: 15000 })).data;
  }

  const [followers, following, friends] = await Promise.all([
    getCount(`https://friends.roblox.com/v1/users/${userId}/followers/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/followings/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/friends/count`)
  ]);

  const avatar = await fetchAvatar(userId);

  return {
    username: profile.name,
    displayName: profile.displayName,
    userId,
    created: profile.created,
    followers,
    following,
    friends,
    avatar
  };
}

async function checkRobloxAvatarOnly(username) {
  const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
    usernames: [username],
    excludeBannedUsers: false
  }, { timeout: 15000 });

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;
  const avatar = await fetchAvatar(userId);

  return {
    username: user.name,
    displayName: user.displayName || user.name,
    userId,
    avatar
  };
}

// === DOWNLOAD FILE TXT DARI ATTACHMENT DISCORD ===
async function downloadTextFile(attachment) {
  const urls = [attachment.proxyURL, attachment.url].filter(Boolean);
  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; RobloxCheckerBot/1.0)"
  };

  let lastErr = null;

  for (const url of urls) {
    try {
      const res = await axios.get(url, {
        responseType: "arraybuffer",
        headers,
        timeout: 15000
      });
      const buf = Buffer.isBuffer(res.data) ? res.data : Buffer.from(res.data);
      return buf.toString("utf8").replace(/^\uFEFF/, "");
    } catch (e) {
      lastErr = e;
    }
  }

  throw new Error(`Gagal download file attachment: ${lastErr?.message || "unknown"}`);
}

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`TARGET_CHANNEL_ID: ${TARGET_CHANNEL_ID || "(pakai channel tempat command diketik)"}`);
  console.log(`ALLOWED_GUILD: ${ALLOWED_GUILD || "(semua server)"}`);
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;
  if (ALLOWED_GUILD && message.guildId !== ALLOWED_GUILD) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();

  if (command === "stop") {
    if (activeJobs.has(message.author.id)) {
      activeJobs.delete(message.author.id);
      return message.reply("🛑 **Sinyal stop diterima!** Bot akan menghentikan proses pengecekan dalam beberapa detik ke depan.");
    } else {
      return message.reply("❌ Lu nggak sedang menjalankan proses `!bulk` apa pun.");
    }
  }

  const allCommands = ["cek", "bulk"];
  if (allCommands.includes(command)) {
    if (cooldowns.has(message.author.id)) {
      const expirationTime = cooldowns.get(message.author.id) + COOLDOWN_TIME;
      if (Date.now() < expirationTime) {
        const timeLeft = (expirationTime - Date.now()) / 1000;
        return message.reply(`⏳ Sabar ya! Tunggu **${timeLeft.toFixed(1)} detik** lagi.`);
      }
    }
    cooldowns.set(message.author.id, Date.now());
    setTimeout(() => cooldowns.delete(message.author.id), COOLDOWN_TIME);
  }

  // ==========================================
  // 1. !CEK
  // ==========================================
  if (command === "cek") {
    const username = args[0];
    if (!username) return message.reply("❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`");

    const loading = await message.reply("🔎 Sedang mengecek profil Roblox...");

    try {
      const user = await checkRobloxFull(username);
      if (!user) {
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("ROBLOX PROFILE CHECKER")
          .setDescription(`**${username}**\n\n🟢 **USERNAME AVAILABLE**`)
          .setTimestamp();
        return loading.edit({ content: "", embeds: [embed] });
      }

      const formattedDate = new Date(user.created).toLocaleDateString("id-ID", {
        day: "numeric", month: "long", year: "numeric"
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("ROBLOX PROFILE CHECKER")
        .setURL(`https://www.roblox.com/users/${user.userId}/profile`)
        .setDescription(`**[${user.displayName}](https://www.roblox.com/users/${user.userId}/profile)**\n🔒 **USERNAME TAKEN**`)
        .addFields(
          { name: "Username", value: user.username, inline: true },
          { name: "User ID", value: String(user.userId), inline: true },
          { name: "Account Created", value: formattedDate, inline: true },
          { name: "👥 Followers", value: formatNumber(user.followers), inline: true },
          { name: "➡️ Following", value: formatNumber(user.following), inline: true },
          { name: "🤝 Friends", value: formatNumber(user.friends), inline: true }
        )
        .setFooter({ text: `Roblox User ID: ${user.userId}` })
        .setTimestamp();

      if (user.avatar) embed.setImage(user.avatar);

      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== ROBLOX CHECKER ERROR ===");
      console.error(error);
      await loading.edit(`❌ Gagal mengambil data.\n\`${error.message}\``);
    }
  }

  // ==========================================
  // 2. !BULK - HANYA AVATAR, PAKAI !stop
  // ==========================================
  if (command === "bulk") {
    if (activeJobs.has(message.author.id)) {
      return message.reply("⚠️ Lu masih punya proses `!bulk` yang jalan. Ketik `!stop` dulu kalau mau batalin.");
    }

    let attachment = message.attachments.first();
    if (!attachment && message.reference) {
      const repliedMessage = await message.fetchReference();
      attachment = repliedMessage.attachments.first();
    }

    if (!attachment || !attachment.name.endsWith('.txt')) {
      return message.reply("❌ Kirim file `.txt` bareng command ini (atau reply pesan yang ada file `.txt`-nya)!\nContoh: Ketik `!bulk` sambil nge-attach file `usernames.txt`.");
    }

    const loading = await message.reply("✅ **File diterima!** Bot sedang mengecek avatar Roblox di latar belakang. Ketik `!stop` untuk membatalkan.");

    try {
      activeJobs.set(message.author.id, true);

      const textContent = await downloadTextFile(attachment);

      let usernames = textContent
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => line.split(":")[0].trim())
        .filter(Boolean);

      usernames = [...new Set(usernames.map(u => u.toLowerCase()))];

      if (usernames.length === 0) {
        activeJobs.delete(message.author.id);
        return loading.edit("❌ File `.txt` kosong atau formatnya salah. Pastikan 1 username per baris.");
      }

      if (usernames.length > 1000) {
        usernames = usernames.slice(0, 1000);
        message.channel.send("⚠️ *File lu lebih dari 1000 nama. Bot hanya akan mengecek 1000 nama pertama agar tidak crash.*");
      }

      // Tentukan channel tujuan
      let targetChannel = message.channel;
      if (TARGET_CHANNEL_ID) {
        try {
          targetChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
        } catch (err) {
          activeJobs.delete(message.author.id);
          if (err.code === 50001) {
            return loading.edit(
              `❌ **Bot belum punya akses ke channel target** (\`${TARGET_CHANNEL_ID}\`).\n\n` +
              `**Solusi:**\n` +
              `• Invite bot ke server channel itu, lalu kasih izin **View Channel**, **Send Messages**, **Embed Links**.\n` +
              `• Atau kosongkan \`TARGET_CHANNEL_ID\` di Railway biar hasil dikirim ke channel ini aja.`
            );
          }
          return loading.edit(`❌ Gagal fetch channel target.\nDetail: \`${err.message}\``);
        }
      }

      if (!targetChannel || !targetChannel.isTextBased()) {
        activeJobs.delete(message.author.id);
        return loading.edit("❌ Channel tujuan tidak valid atau bukan text channel.");
      }

      await loading.edit(`⏳ **Memproses ${usernames.length} username Roblox...**\n*(Ketik \`!stop\` untuk membatalkan)*`);

      let sent = 0;
      let notFound = 0;

      for (let i = 0; i < usernames.length; i++) {
        if (!activeJobs.has(message.author.id)) {
          return loading.edit(`🛑 **Proses dibatalkan oleh user!** Bot berhenti di nama ke-${i}.`);
        }

        const name = usernames[i];

        try {
          const user = await checkRobloxAvatarOnly(name);
          if (!user) {
            notFound++;
            continue;
          }

          const embed = new EmbedBuilder()
            .setColor(0x5865f2)
            .setAuthor({
              name: user.displayName,
              iconURL: user.avatar || undefined,
              url: `https://www.roblox.com/users/${user.userId}/profile`
            })
            .setTitle(`@${user.username}`)
            .setURL(`https://www.roblox.com/users/${user.userId}/profile`)
            .setDescription(`**User ID:** \`${user.userId}\``)
            .setFooter({ text: `Roblox User ID: ${user.userId}` })
            .setTimestamp();

          if (user.avatar) embed.setImage(user.avatar);

          await targetChannel.send({ embeds: [embed] });
          sent++;

          await new Promise(r => setTimeout(r, 700));

        } catch (err) {
          if (err.response && err.response.status === 429) {
            const retryAfter = err.response.headers?.["retry-after"] || 3;
            await new Promise(r => setTimeout(r, Number(retryAfter) * 1000 + 500));
            i--;
            continue;
          }
          console.warn(`[BULK] Gagal proses ${name}:`, err.message);
        }
      }

      activeJobs.delete(message.author.id);
      await loading.edit(`✅ Pengecekan selesai! **${sent} avatar** terkirim ke channel target. (${notFound} username tidak ditemukan)`);

    } catch (error) {
      activeJobs.delete(message.author.id);
      console.error("=== BULK ROBLOX ERROR ===");
      console.error(error);
      await loading.edit(`❌ Gagal mengecek file.\nDetail: \`${error.message}\``);
    }
  }
});

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}
client.login(TOKEN);
