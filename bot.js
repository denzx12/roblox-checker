const {
  Client,
  GatewayIntentBits,
  EmbedBuilder
} = require("discord.js");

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

// ================= FORMAT ANGKA =================
function formatNumber(num) {
  if (typeof num !== "number") return "N/A";
  return num.toLocaleString("id-ID");
}

// ================= GET COUNT =================
async function getCount(url) {
  try {
    const response = await axios.get(url, { timeout: 15000 });
    const count = response.data.count;
    return typeof count === "number" ? count : null;
  } catch (error) {
    console.error("Count API Error:", error.message);
    return null;
  }
}

// ================= ROBLOX CHECKER =================
async function checkRoblox(username) {
  // 1. Cek Username & Ambil ID
  const lookup = await axios.post(
    "https://users.roblox.com/v1/usernames/users",
    {
      usernames: [username],
      excludeBannedUsers: false
    },
    { timeout: 15000 }
  );

  const user = lookup.data.data?.[0];
  if (!user) return null;

  const userId = user.id;

  // 2. Ambil Profil
  const profileResponse = await axios.get(
    `https://users.roblox.com/v1/users/${userId}`,
    { timeout: 15000 }
  );
  const profile = profileResponse.data;

  // 3. Ambil Sosmed
  const [followers, following, friends] = await Promise.all([
    getCount(`https://friends.roblox.com/v1/users/${userId}/followers/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/followings/count`),
    getCount(`https://friends.roblox.com/v1/users/${userId}/friends/count`)
  ]);

  // 4. Ambil Gambar Avatar Full Body
  let avatar = null;
  try {
    const avatarResponse = await axios.get(
      "https://thumbnails.roblox.com/v1/users/avatar",
      {
        params: {
          userIds: userId,
          size: "420x420",
          format: "Png",
          isCircular: false
        },
        timeout: 15000
      }
    );
    avatar = avatarResponse.data.data?.[0]?.imageUrl || null;
  } catch (error) {
    console.error("Avatar Error:", error.message);
  }

  // 5. Ambil Item yang SEDANG DIPAKAI (Avatar API)
  let items = [];
  let apiError = false;
  try {
    // Ambil asset ID dari avatar
    const avatarDetails = await axios.get(`https://avatar.roblox.com/v1/users/${userId}/avatar`, { timeout: 15000 });
    
    // Kumpulkan semua asset ID (baju, aksesoris, dll)
    const assetIds = [];
    if (avatarDetails.data.assets) {
      avatarDetails.data.assets.forEach(asset => assetIds.push(asset.id));
    }
    
    // Cari harga tiap item ke Catalog API (max 10 request biar ga kena limit)
    const uniqueIds = [...new Set(assetIds)].slice(0, 10); 
    
    for (const id of uniqueIds) {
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
        // Skip jika item tertentu gagal diambil harganya (misal limited/resale)
      }
      // Jeda sedikit biar ga kena rate limit
      await new Promise(r => setTimeout(r, 300)); 
    }
  } catch (error) {
    console.error("=== INVENTORY/Avatar API ERROR ===");
    console.error("Status:", error.response?.status);
    console.error("Message:", error.message);
    apiError = true;
  }

  // 6. Hitung Total Harga
  let totalHarga = 0;
  const itemList = [];

  for (const item of items) {
    if (item.price > 0) {
      totalHarga += item.price;
      itemList.push(`• ${item.name} — ${item.price.toLocaleString('id-ID')} Robux`);
    } else {
      itemList.push(`• ${item.name} — (Gratis/Tidak Diketahui)`);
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

// ================= BOT READY =================
client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log("Roblox Checker Online!");
});

// ================= EVENT MESSAGE =================
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();

  // ==========================================
  // COMMAND !CEK (ALL IN ONE)
  // ==========================================
  if (command === "cek") {
    const username = args[0];

    if (!username) {
      return message.reply("❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`");
    }

    const loading = await message.reply("🔎 Sedang mengecek profil & item avatar...");

    try {
      const user = await checkRoblox(username);

      // ================= JIKA USERNAME TERSEDIA =================
      if (!user) {
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("ROBLOX PROFILE CHECKER")
          .setDescription(`**${username}**\n\n🟢 **USERNAME AVAILABLE**`)
          .setFooter({ text: "Roblox Username Checker" })
          .setTimestamp();

        return loading.edit({ content: "", embeds: [embed] });
      }

      // ================= FORMAT TANGGAL =================
      const formattedDate = new Date(user.created).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric"
      });

      // ================= BIKIN EMBED =================
      const embed = new EmbedBuilder()
        .setColor(user.apiError ? 0xffa500 : 0x5865f2) 
        .setTitle("ROBLOX PROFILE & INVENTORY")
        .setURL(`https://www.roblox.com/users/${user.userId}/profile`)
        .setDescription(
          `**[${user.displayName}](https://www.roblox.com/users/${user.userId}/profile)**\n🔒 **USERNAME TAKEN**`
        )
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

      // Tampilkan Gambar Avatar Full Body
      if (user.avatar) {
        embed.setImage(user.avatar);
      }

      // Tampilkan Info Item & Harga
      if (user.apiError) {
        embed.addFields({
          name: `⚠️ Info Item`,
          value: `Gagal mengambil data item dari Roblox.`,
        });
      } else {
        embed.addFields({
          name: `👕 Item yang Sedang Dipakai`,
          value: user.itemList.length
            ? user.itemList.join('\n')
            : 'Tidak ada item.',
        });
        embed.addFields({
          name: '💰 Total Harga (Item Dipakai)',
          value: `**${user.totalHarga.toLocaleString('id-ID')} Robux**`,
        });
      }

      await loading.edit({ content: "", embeds: [embed] });

    } catch (error) {
      console.error("=== CHECKER ERROR ===");
      console.error("Status:", error.response?.status);
      console.error("Message:", error.message);

      let errMsg = '❌ Gagal mengambil data Roblox. Coba lagi nanti.';
      if (error.response?.status === 429) {
        errMsg = '❌ Kena rate limit Roblox. Coba lagi beberapa saat.';
      }
      
      await loading.edit(errMsg);
    }
  }
});

// ================= LOGIN =================
if (!TOKEN) {
    console.error("TOKEN belum diatur!");
    process.exit(1);
}
  
client.login(TOKEN);
