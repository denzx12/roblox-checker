const { Client, GatewayIntentBits, EmbedBuilder, Collection, AttachmentBuilder } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// === ID CHANNEL TUJUAN UNTUK HASIL BULK ROBLOX ===
const TARGET_CHANNEL_ID = "1580444780251447407"; 

// === TEMPAT NYIMPEN COOLDOWN ===
const cooldowns = new Collection();
const COOLDOWN_TIME = 15000; // 15 detik

// === TEMPAT NYIMPEN PROSES BULK YANG LAGI JALAN ===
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
  } catch (error) {
    return null;
  }
}

// === FUNGSI AMBIL AVATAR (DENGAN RETRY KALAU PENDING) ===
async function fetchAvatar(userId, retries = 5) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await axios.get("https://thumbnails.roblox.com/v1/users/avatar", {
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

      // Kalau state masih "Pending", tunggu bentar lalu coba lagi
      await new Promise(r => setTimeout(r, 1500));
    } catch (e) {
      // Kalau error, tunggu bentar lalu coba lagi
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  return null;
}

async function checkRoblox(username) {
  // 1) Cari User ID
  const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
    usernames: [username],
    excludeBannedUsers: false
  }, { timeout: 15000 });

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;

  // 2) Ambil profil (direct roblox, fallback ke roproxy kalau gagal)
  let profile;
  try {
    profile = (await axios.get(`https://users.roblox.com/v1/users/${userId}`, { timeout: 15000 })).data;
  } catch {
    profile = (await axios.get(`https://users.roproxy.com/v1/users/${userId}`, { timeout: 15000 })).data;
  }

  // 3) Ambil counts (parallel)
  const [followers, following, friends] = await Promise.all([
    getCount(`https://friends.roblox.com/v1/users/${userId}/followers/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/followings/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/friends/count`)
  ]);

  // 4) Ambil avatar (dengan retry)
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

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();

  // ==========================================
  // COMMAND !STOP (BATALKAN PROSES BULK)
  // ==========================================
  if (command === "stop") {
    if (activeJobs.has(message.author.id)) {
      activeJobs.delete(message.author.id);
      return message.reply("🛑 **Sinyal stop diterima!** Bot akan menghentikan proses pengecekan dalam beberapa detik ke depan.");
    } else {
      return message.reply("❌ Lu nggak sedang menjalankan proses `!bulk` apa pun.");
    }
  }

  // ==========================================
  // LOGIKA COOLDOWN (Hanya untuk !cek dan !bulk)
  // ==========================================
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
  // 1. COMMAND !CEK (ROBLOX)
  // ==========================================
  if (command === "cek") {
    const username = args[0];
    if (!username) return message.reply("❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`");

    const loading = await message.reply("🔎 Sedang mengecek profil Roblox...");

    try {
      const user = await checkRoblox(username);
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

      // === SET FOTO PROFIL ===
      if (user.avatar) {
        embed.setImage(user.avatar);
      } else {
        console.warn(`[AVATAR] Gagal ambil avatar untuk userId ${user.userId} (username: ${user.username})`);
        // Optional: pakai thumbnail fallback kalau avatar gagal
        embed.setThumbnail(`https://www.roblox.com/headshot-thumbnail/image?userId=${user.userId}&width=420&height=420&format=png`);
      }

      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== ROBLOX CHECKER ERROR ===");
      console.error(error);
      await loading.edit('❌ Gagal mengambil data. Coba lagi nanti.');
    }
  }

  // ==========================================
  // 2. COMMAND !BULK (ROBLOX - FILE TXT)
  // ==========================================
  if (command === "bulk") {
    if (activeJobs.has(message.author.id)) return message.reply("⚠️ Lu masih punya proses `!bulk` yang jalan. Ketik `!stop` dulu kalau mau batalin.");

    let attachment = message.attachments.first();
    if (!attachment && message.reference) {
      const repliedMessage = await message.fetchReference();
      attachment = repliedMessage.attachments.first();
    }

    if (!attachment || !attachment.name.endsWith('.txt')) {
      return message.reply("❌ Kirim file `.txt` bareng command ini (atau reply pesan yang ada file `.txt`-nya)!\nContoh: Ketik `!bulk` sambil nge-attach file `usernames.txt`.");
    }

    const loading = await message.reply("✅ **File diterima!** Bot sedang mengecek username Roblox di latar belakang. Ketik `!stop` untuk membatalkan.");

    try {
      activeJobs.set(message.author.id, true);

      const response = await axios.get(attachment.url);
      const textContent = response.data;

      let usernames = textContent.split(/\r?\n/).map(u => u.trim()).filter(Boolean);

      if (usernames.length === 0) {
        activeJobs.delete(message.author.id);
        return loading.edit("❌ File `.txt` kosong atau formatnya salah. Pastikan 1 username per baris.");
      }

      if (usernames.length > 1000) {
        usernames = usernames.slice(0, 1000);
        message.channel.send("⚠️ *File lu lebih dari 1000 nama. Bot hanya akan mengecek 1000 nama pertama agar tidak crash.*");
      }

      let availableList = [];

      await loading.edit(`⏳ **Memproses ${usernames.length} username Roblox...**\n*(Ketik \`!stop\` untuk membatalkan)*`);

      for (let i = 0; i < usernames.length; i += 10) {
        if (!activeJobs.has(message.author.id)) {
          return loading.edit(`🛑 **Proses dibatalkan oleh user!** Bot berhenti di nama ke-${i}.`);
        }

        const chunk = usernames.slice(i, i + 10);

        try {
          const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
            usernames: chunk,
            excludeBannedUsers: false
          }, { timeout: 15000 });

          const foundUsers = lookup.data.data || [];
          const foundNames = foundUsers.map(u => u.name.toLowerCase());

          for (const name of chunk) {
            if (!foundNames.includes(name.toLowerCase())) {
              availableList.push(name);
            }
          }
        } catch (err) {
          if (err.response && err.response.status === 429) {
            await new Promise(r => setTimeout(r, 5000));
            i -= 10;
          }
        }
      }

      activeJobs.delete(message.author.id);

      try {
        const targetChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
        if (!targetChannel) return loading.edit("❌ Gagal mengirim hasil. Channel tujuan tidak ditemukan.");

        if (availableList.length === 0) {
          await targetChannel.send(`📝 **Roblox Bulk Check Selesai.** Dari ${usernames.length} nama, **TIDAK ADA** yang valid/available.`);
          return loading.edit("✅ Pengecekan selesai. Hasil kosong (tidak ada yang valid).");
        }

        const validText = availableList.join('\n');
        const buffer = Buffer.from(validText, 'utf-8');
        const newFileName = `VALID_ROBLOX_${attachment.name}`;
        const newAttachment = new AttachmentBuilder(buffer, { name: newFileName });

        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("✅ VALID ROBLOX USERNAME DITEMUKAN!")
          .setDescription(`Berhasil menemukan **${availableList.length} username** Roblox yang tersedia dari total ${usernames.length} yang dicek.`)
          .setTimestamp();

        await targetChannel.send({ embeds: [embed], files: [newAttachment] });
        await loading.edit(`✅ Pengecekan selesai! **${availableList.length} nama valid** telah dikirim ke channel rahasia.`);

      } catch (err) {
        console.error("Gagal kirim ke target channel:", err.message);
        await loading.edit("❌ Bot gagal mengirim ke channel target. Pastikan bot sudah diundang dan punya izin kirim file.");
      }

    } catch (error) {
      activeJobs.delete(message.author.id);
      console.error("=== BULK ROBLOX ERROR ===");
      await loading.edit("❌ Gagal mengecek file. Pastikan format isinya 1 username per baris.");
    }
  }
});

// ==========================================
// LOGIN
// ==========================================
if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}
client.login(TOKEN);
