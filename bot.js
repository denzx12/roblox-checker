const { Client, GatewayIntentBits, EmbedBuilder, Collection } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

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
  } catch (error) {
    console.error("Avatar Error:", error.message);
  }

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

  if (command === "cek") {
    // === LOGIKA COOLDOWN DIMULAI ===
    if (cooldowns.has(message.author.id)) {
      const expirationTime = cooldowns.get(message.author.id) + COOLDOWN_TIME;
      
      if (Date.now() < expirationTime) {
        const timeLeft = (expirationTime - Date.now()) / 1000;
        return message.reply(`⏳ Sabar ya! Tunggu **${timeLeft.toFixed(1)} detik** lagi sebelum pakai command ini.`);
      }
    }

    // Set cooldown buat user ini
    cooldowns.set(message.author.id, Date.now());
    
    // Hapus cooldown dari memory setelah waktunya habis (biar memori bot ga penuh)
    setTimeout(() => cooldowns.delete(message.author.id), COOLDOWN_TIME);
    // === LOGIKA COOLDOWN SELESAI ===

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
});

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}
client.login(TOKEN);
