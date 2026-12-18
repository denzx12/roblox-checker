const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  Collection,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// Channel tujuan kirim hasil !bulk (bisa diatur dari Railway Variables)
const TARGET_CHANNEL_ID = process.env.TARGET_CHANNEL_ID || "1580444780251447407";

// Kalau diisi, bot cuma respon di server (guild) ini. Kalau kosong, bot respon di semua server.
const ALLOWED_GUILD = process.env.ALLOWED_GUILD || null;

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

// === PROGRESS BAR ===
function makeProgressBar(current, total, size = 20) {
  const ratio = total > 0 ? current / total : 0;
  const filled = Math.round(ratio * size);
  const bar = "█".repeat(filled) + "░".repeat(size - filled);
  const pct = Math.floor(ratio * 100);
  return `\`[${bar}]\` **${pct}%** • \`${current}/${total}\``;
}

async function getCount(url) {
  try {
    const response = await axios.get(url, { timeout: 15000 });
    return response.data.count || null;
  } catch {
    return null;
  }
}

// === AMBIL AVATAR: coba full -> bust -> headshot, retry kalau Pending ===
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
      } catch {
        // lanjut endpoint berikutnya
      }
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  return null;
}

// === VERSI LENGKAP (untuk !cek) ===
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

// === VERSI RINGKAS (untuk !bulk - avatar saja) ===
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

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`TARGET_CHANNEL_ID: ${TARGET_CHANNEL_ID}`);
  console.log(`ALLOWED_GUILD: ${ALLOWED_GUILD || "(semua server)"}`);
});

// === BUTTON INTERACTION HANDLER (STOP BUTTON) ===
client.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton()) return;
  if (!interaction.customId.startsWith("stop_bulk_")) return;

  const userId = interaction.customId.replace("stop_bulk_", "");

  if (interaction.user.id !== userId) {
    return interaction.reply({ content: "❌ Tombol ini bukan punya lu!", ephemeral: true });
  }

  if (!activeJobs.has(userId)) {
    return interaction.reply({ content: "❌ Tidak ada proses `!bulk` yang sedang berjalan.", ephemeral: true });
  }

  activeJobs.delete(userId);
  await interaction.reply({ content: "🛑 **Sinyal stop diterima!** Bot akan berhenti dalam beberapa detik.", ephemeral: true });
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  // Batasi bot hanya di server tertentu kalau ALLOWED_GUILD di-set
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
  // 1. !CEK - LENGKAP (followers, following, friends, avatar)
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

      if (user.avatar) {
        embed.setImage(user.avatar);
      }

      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== ROBLOX CHECKER ERROR ===");
      console.error(error);
      await loading.edit("❌ Gagal mengambil data. Coba lagi nanti.");
    }
  }

  // ==========================================
  // 2. !BULK - HANYA AVATAR + PROGRESS BAR + STOP BUTTON
  // ==========================================
  if (command === "bulk") {
    if (activeJobs.has(message.author.id)) {
      return message.reply("⚠️ Lu masih punya proses `!bulk` yang jalan. Klik tombol **Stop** atau ketik `!stop` dulu.");
    }

    let attachment = message.attachments.first();
    if (!attachment && message.reference) {
      const repliedMessage = await message.fetchReference();
      attachment = repliedMessage.attachments.first();
    }

    if (!attachment || !attachment.name.endsWith('.txt')) {
      return message.reply("❌ Kirim file `.txt` bareng command ini (atau reply pesan yang ada file `.txt`-nya)!\nContoh: Ketik `!bulk` sambil nge-attach file `usernames.txt`.");
    }

    const stopButton = new ButtonBuilder()
      .setCustomId(`stop_bulk_${message.author.id}`)
      .setLabel("Stop")
      .setEmoji("🛑")
      .setStyle(ButtonStyle.Danger);

    const row = new ActionRowBuilder().addComponents(stopButton);

    const loading = await message.reply({
      content: "✅ **File diterima!** Bot sedang mengecek avatar Roblox di latar belakang. Klik tombol **Stop** untuk membatalkan.",
      components: [row]
    });

    try {
      activeJobs.set(message.author.id, true);

      const response = await axios.get(attachment.url);
      const textContent = response.data;

      let usernames = textContent
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => line.split(":")[0].trim())
        .filter(Boolean);

      usernames = [...new Set(usernames.map(u => u.toLowerCase()))];

      if (usernames.length === 0) {
        activeJobs.delete(message.author.id);
        return loading.edit({
          content: "❌ File `.txt` kosong atau formatnya salah. Pastikan 1 username per baris.",
          components: []
        });
      }

      if (usernames.length > 1000) {
        usernames = usernames.slice(0, 1000);
        message.channel.send("⚠️ *File lu lebih dari 1000 nama. Bot hanya akan mengecek 1000 nama pertama agar tidak crash.*");
      }

      const targetChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
      if (!targetChannel) {
        activeJobs.delete(message.author.id);
        return loading.edit({
          content: "❌ Gagal mengirim hasil. Channel tujuan tidak ditemukan.",
          components: []
        });
      }

      await loading.edit({
        content: `${makeProgressBar(0, usernames.length)}\n⏳ **Memproses ${usernames.length} username...**`,
        components: [row]
      });

      let sent = 0;
      let notFound = 0;
      let lastProgressUpdate = 0;
      const PROGRESS_INTERVAL = 2500;

      for (let i = 0; i < usernames.length; i++) {
        if (!activeJobs.has(message.author.id)) {
          await loading.edit({
            content: `🛑 **Proses dibatalkan!** Berhenti di \`${i}/${usernames.length}\` username.\n${makeProgressBar(i, usernames.length)}`,
            components: []
          }).catch(() => {});
          return;
        }

        const name = usernames[i];

        try {
          const user = await checkRobloxAvatarOnly(name);
          if (!user) {
            notFound++;
          } else {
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

            if (user.avatar) {
              embed.setImage(user.avatar);
            }

            await targetChannel.send({ embeds: [embed] });
            sent++;

            await new Promise(r => setTimeout(r, 700));
          }
        } catch (err) {
          if (err.response && err.response.status === 429) {
            const retryAfter = err.response.headers?.["retry-after"] || 3;
            await new Promise(r => setTimeout(r, Number(retryAfter) * 1000 + 500));
            i--;
            continue;
          }
          console.warn(`[BULK] Gagal proses ${name}:`, err.message);
        }

        // Update progress bar secara berkala
        if (Date.now() - lastProgressUpdate >= PROGRESS_INTERVAL || i === usernames.length - 1) {
          lastProgressUpdate = Date.now();
          await loading.edit({
            content: `${makeProgressBar(i + 1, usernames.length)}\n⏳ **Memproses...** • ✅ \`${sent}\` terkirim • ❌ \`${notFound}\` tidak ditemukan`,
            components: [row]
          }).catch(() => {});
        }
      }

      activeJobs.delete(message.author.id);
      await loading.edit({
        content: `✅ **Pengecekan selesai!**\n${makeProgressBar(usernames.length, usernames.length)}\n📤 **${sent}** avatar terkirim, **${notFound}** username tidak ditemukan.`,
        components: []
      }).catch(() => {});

    } catch (error) {
      activeJobs.delete(message.author.id);
      console.error("=== BULK ROBLOX ERROR ===");
      await loading.edit({
        content: "❌ Gagal mengecek file. Pastikan format isinya 1 username per baris.",
        components: []
      }).catch(() => {});
    }
  }
});

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}
client.login(TOKEN);
