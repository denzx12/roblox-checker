const { Client, GatewayIntentBits, EmbedBuilder, Collection, AttachmentBuilder } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// === ID CHANNEL TUJUAN UNTUK HASIL !BULK ===
const TARGET_CHANNEL_ID = "1580444780251447407"; 

// === TEMPAT NYIMPEN COOLDOWN ===
const cooldowns = new Collection();
const COOLDOWN_TIME = 15000; // 15 detik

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

async function checkRoblox(username) {
  const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
    usernames: [username],
    excludeBannedUsers: false
  }, { timeout: 15000 });

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;
  const profileResponse = await axios.get(`https://users.roproxy.com/v1/users/${userId}`, { timeout: 15000 });
  const profile = profileResponse.data;

  const [followers, following, friends] = await Promise.all([
    getCount(`https://friends.roproxy.com/v1/users/${userId}/followers/count`),
    getCount(`https://friends.roproxy.com/v1/users/${userId}/followings/count`),
    getCount(`https://friends.roproxy.com/v1/users/${userId}/friends/count`)
  ]);

  let avatar = null;
  try {
    const avatarResponse = await axios.get("https://thumbnails.roproxy.com/v1/users/avatar", {
      params: { userIds: userId, size: "420x420", format: "Png", isCircular: false },
      timeout: 15000
    });
    avatar = avatarResponse.data.data?.[0]?.imageUrl || null;
  } catch (error) {}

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
  // LOGIKA COOLDOWN
  // ==========================================
  if (command === "cek" || command === "bulk") {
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
  // COMMAND !CEK (1 USER)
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

      if (user.avatar) embed.setImage(user.avatar);
      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== CHECKER ERROR ===");
      console.error("Message:", error.message);
      await loading.edit('❌ Gagal mengambil data. Coba lagi nanti.');
    }
  }

  // ==========================================
  // COMMAND !BULK (DARI FILE TXT -> TARGET CHANNEL)
  // ==========================================
  if (command === "bulk") {
    let attachment = message.attachments.first();
    if (!attachment && message.reference) {
      const repliedMessage = await message.fetchReference();
      attachment = repliedMessage.attachments.first();
    }

    if (!attachment || !attachment.name.endsWith('.txt')) {
      return message.reply("❌ Kirim file `.txt` bareng command ini (atau reply pesan yang ada file `.txt`-nya)!\nContoh: Ketik `!bulk` sambil nge-attach file `usernames.txt`.");
    }

    const loading = await message.reply("✅ **File diterima!** Bot sedang mengecek di latar belakang. Hasil yang valid akan dikirim ke channel rahasia.");

    try {
      const response = await axios.get(attachment.url);
      const textContent = response.data;
      
      let usernames = textContent.split(/\r?\n/).map(u => u.trim()).filter(Boolean);
      
      if (usernames.length === 0) {
        return loading.edit("❌ File `.txt` kosong atau formatnya salah. Pastikan 1 username per baris.");
      }

      // Batasi 1000 nama per file biar hosting ga timeout
      if (usernames.length > 1000) {
        usernames = usernames.slice(0, 1000);
        message.channel.send("⚠️ *File lu lebih dari 1000 nama. Bot hanya akan mengecek 1000 nama pertama agar tidak crash.*");
      }

      let availableList = [];
      
      // Cek per 10 username sekaligus (Batch Request)
      for (let i = 0; i < usernames.length; i += 10) {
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
          // Kalau kena rate limit, tidur 5 detik lalu ulangi batch ini
          if (err.response && err.response.status === 429) {
             await new Promise(r => setTimeout(r, 5000)); 
             i -= 10; 
          }
        }
        // Jeda 1.5 detik
        await new Promise(r => setTimeout(r, 1500)); 
      }

      // === KIRIM HASIL KE CHANNEL TARGET ===
      try {
        const targetChannel = await client.channels.fetch(TARGET_CHANNEL_ID);
        
        if (!targetChannel) {
           return loading.edit("❌ Gagal mengirim hasil. Channel tujuan tidak ditemukan atau bot tidak punya akses.");
        }

        if (availableList.length === 0) {
          await targetChannel.send(`📝 Pengecekan selesai. Dari ${usernames.length} nama, **TIDAK ADA** yang valid/available.`);
          return loading.edit("✅ Pengecekan selesai. Hasil kosong (tidak ada yang valid).");
        }

        const validText = availableList.join('\n');
        const buffer = Buffer.from(validText, 'utf-8');
        const newFileName = `VALID_${attachment.name}`;
        const newAttachment = new AttachmentBuilder(buffer, { name: newFileName });

        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("✅ VALID USERNAME DITEMUKAN!")
          .setDescription(`Berhasil menemukan **${availableList.length} username** yang tersedia dari total ${usernames.length} yang dicek.`)
          .setTimestamp();

        await targetChannel.send({ embeds: [embed], files: [newAttachment] });
        await loading.edit(`✅ Pengecekan selesai! **${availableList.length} nama valid** telah dikirim ke channel rahasia.`);

      } catch (err) {
        console.error("Gagal kirim ke target channel:", err.message);
        await loading.edit("❌ Bot gagal mengirim ke channel target. Pastikan bot sudah diundang ke server tersebut dan punya izin kirim file.");
      }

    } catch (error) {
       console.error("=== BULK FILE ERROR ===");
       console.error(error.message);
       await loading.edit("❌ Gagal mengecek file. Pastikan format isinya 1 username per baris.");
    }
  }
});

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}
client.login(TOKEN);
