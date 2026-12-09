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
  // 1. Ambil ID & Profil (masih pakai API resmi)
  const lookup = await axios.post("https://users.roblox.com/v1/usernames/users", {
    usernames: [username],
    excludeBannedUsers: false
  }, { timeout: 15000 });

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;

  const profileResponse = await axios.get(`https://users.roblox.com/v1/users/${userId}`, { timeout: 15000 });
  const profile = profileResponse.data;

  const [followers, following, friends] = await Promise.all([
    getCount(`https://friends.roblox.com/v1/users/${userId}/followers/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/followings/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/friends/count`)
  ]);

  // 2. Ambil Gambar Avatar Full Body
  let avatar = null;
  try {
    const avatarResponse = await axios.get("https://thumbnails.roblox.com/v1/users/avatar", {
      params: { userIds: userId, size: "420x420", format: "Png", isCircular: false },
      timeout: 15000
    });
    avatar = avatarResponse.data.data?.[0]?.imageUrl || null;
  } catch (error) {
    console.error("Avatar Error:", error.message);
  }

  // 3. Ambil Item yang Dipakai (PAKAI PROXY!)
  let items = [];
  let apiError = false;
  try {
    // Ganti .roblox.com jadi .roproxy.com
    const proxyUrl = `https://avatar.roproxy.com/v1/users/${userId}/currently-wearing`;
    const wearingRes = await axios.get(proxyUrl, { timeout: 15000 });
    
    // Ambil list ID item
    const assetIds = wearingRes.data.assetIds || [];

    // 4. Ambil Nama & Harga tiap item (juga pakai proxy kalau perlu, tapi catalog biasanya aman)
    for (const id of assetIds.slice(0, 10)) { // Batasi 10 item
      try {
        const catalogRes = await axios.get(`https://catalog.roblox.com/v1/catalog/items/details`, {
          params: { itemIds: id },
          timeout: 10000
        });
        if (catalogRes.data.data && catalogRes.data.data.length > 0) {
          const itemData = catalogRes.data.data[0];
          items.push({
            name: itemData.name,
            price: itemData.price || itemData.lowestPrice || 0
          });
        }
      } catch (err) {
        // Skip item yang gagal diambil harganya
      }
      await new Promise(r => setTimeout(r, 300)); // Jeda anti-limit
    }
  } catch (error) {
    console.error("=== INVENTORY PROXY ERROR ===");
    console.error("Status:", error.response?.status);
    console.error("Message:", error.message);
    apiError = true;
  }

  // 5. Hitung Total
  let totalHarga = 0;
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
    apiError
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

      if (user.apiError) {
        embed.addFields({ name: `⚠️ Info Item`, value: `Gagal mengambil data item dari Roblox (Proxy sibuk).` });
      } else {
        const displayItems = user.itemList.slice(0, 10);
        embed.addFields({
          name: `👕 Item yang Sedang Dipakai`,
          value: displayItems.length ? displayItems.join('\n') : 'Tidak ada item.',
        });
        embed.addFields({ name: '💰 Total Harga (Item Dipakai)', value: `**${user.totalHarga.toLocaleString('id-ID')} Robux**` });
      }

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
