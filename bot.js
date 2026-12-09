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

  // 3. AMBIL TOTAL RAP DARI ROLIMONS (ANTI BLOKIR)
  let rolimonsRap = 0;
  try {
    const rolimonsRes = await axios.get(`https://www.rolimons.com/playerapi/player/${userId}`, { timeout: 10000 });
    if (rolimonsRes.data && rolimonsRes.data.success) {
      rolimonsRap = rolimonsRes.data.rap || 0;
    }
  } catch (error) {
    console.error("Rolimons API Error:", error.message);
  }

  // 4. Ambil Item yang Dipakai (Coba lewat API Avatar)
  let items = [];
  let apiError = false;
  try {
    // Pake direct API dulu, kalau gagal baru proxy
    const avatarDetails = await axios.get(`https://avatar.roblox.com/v1/users/${userId}/avatar`, { timeout: 15000 });
    const equippedAssets = avatarDetails.data.assets || [];
    
    console.log(`[DEBUG] Jumlah item yang dipakai ${username}:`, equippedAssets.length);

    for (const asset of equippedAssets.slice(0, 10)) {
      let price = 0;
      try {
        const ecoRes = await axios.get(`https://economy.roblox.com/v2/assets/${asset.id}/details`, { timeout: 10000 });
        price = ecoRes.data.PriceInRobux || 0;
      } catch (err) {
        // Skip harga kalau error
      }
      
      items.push({
        name: asset.name,
        price: price
      });
      await new Promise(r => setTimeout(r, 300)); // Jeda anti limit
    }
  } catch (error) {
    console.error("=== INVENTORY API ERROR ===");
    console.error("Status:", error.response?.status);
    console.error("Message:", error.message);
    apiError = true;
  }

  // 5. Hitung Total Harga (Gabungan dari item yang dapet diambil + RAP Rolimons)
  let totalHarga = rolimonsRap; // Mulai dari RAP Rolimons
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
    rolimonsRap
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
        .setColor(0x5865f2)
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
          value: user.itemList.slice(0, 10).join('\n'),
        });
      } else {
        embed.addFields({
          name: `👕 Item yang Sedang Dipakai`,
          value: `Tidak dapat mengambil list item (Roblox memblokir API dari Hosting).`,
        });
      }

      // Tampilkan Harga (Gabungan RAP Rolimons & Item)
      embed.addFields({ 
        name: '💰 Estimasi Harga (RAP + Item)', 
        value: `**${user.totalHarga.toLocaleString('id-ID')} Robux**\n*(Terdiri dari RAP Rolimons: ${user.rolimonsRap.toLocaleString('id-ID')} Robux)*` 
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
