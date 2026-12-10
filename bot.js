const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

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
  // 1. Ambil ID & Profil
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

  // 2. Ambil Gambar Avatar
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

  // 3. AMBIL DATA DARI BLOX.LINK (Nge-bypass blokir Roblox)
  let items = [];
  let totalRap = 0;
  let apiError = false;

  try {
    // Ambil RAP (Recent Average Price)
    const rapRes = await axios.get(`https://api.blox.link/v4/public/roblox/user/${userId}/rap`, { timeout: 10000 });
    if (rapRes.data && rapRes.data.rap) {
      totalRap = rapRes.data.rap;
    }

    // Ambil item yang dipakai
    const avatarRes = await axios.get(`https://api.blox.link/v4/public/roblox/user/${userId}/avatar`, { timeout: 10000 });
    if (avatarRes.data && avatarRes.data.assets) {
      // Ambil 10 item pertama
      const assets = avatarRes.data.assets.slice(0, 10);
      
      for (const asset of assets) {
        items.push({
          name: asset.name || "Unknown Item",
          price: asset.price || 0 // Blox.link biasanya ngasih harga
        });
      }
    }

  } catch (error) {
    console.error("=== BLOX.LINK ERROR ===");
    console.error("Status:", error.response?.status);
    console.error("Message:", error.message);
    apiError = true;
  }

  // 4. Hitung Total
  let totalHarga = totalRap; // Mulai dari RAP akun
  const itemList = [];
  
  for (const item of items) {
    if (item.price > 0) {
      totalHarga += item.price;
      itemList.push(`• ${item.name} — ${item.price.toLocaleString('id-ID')} Robux`);
    } else {
      itemList.push(`• ${item.name} — (Gratis/Unknown)`);
    }
  }

  return {
    username: profile.name,
    displayName: profile.displayName,
    userId,
    created: profile.created,
    followers,
    following,
    friends,
    avatar,
    totalHarga,
    itemList,
    apiError,
    totalRap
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
    const username = args[0];
    if (!username) return message.reply("❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`");

    const loading = await message.reply("🔎 Sedang mengecek profil & item avatar...");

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
        .setColor(user.apiError ? 0xffa500 : 0x5865f2)
        .setTitle("ROBLOX PROFILE & INVENTORY")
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

      // Tampilkan Item
      if (user.itemList.length > 0) {
        embed.addFields({
          name: `👕 Item yang Sedang Dipakai`,
          value: user.itemList.join('\n'),
        });
      } else {
        embed.addFields({
          name: `👕 Item yang Sedang Dipakai`,
          value: `Tidak dapat mengambil list item.`,
        });
      }

      // Tampilkan Harga
      embed.addFields({ 
        name: '💰 Estimasi Harga (RAP)', 
        value: `**${user.totalHarga.toLocaleString('id-ID')} Robux**` 
      });

      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== CHECKER ERROR ===");
      console.error("Status:", error.response?.status);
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
