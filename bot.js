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
  return String(num);
}

// ================= GET COUNT =================

async function getCount(url) {
  try {
    const response = await axios.get(url, {
      timeout: 15000
    });

    const count = response.data.count;

    return typeof count === "number" ? count : null;

  } catch (error) {
    console.error("Count API Error:", error.message);
    return null;
  }
}

// ================= ROBLOX CHECKER =================

async function checkRoblox(username) {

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

  const profileResponse = await axios.get(
    `https://users.roblox.com/v1/users/${userId}`,
    { timeout: 15000 }
  );

  const profile = profileResponse.data;

  const [followers, following, friends] =
    await Promise.all([
      getCount(
        `https://friends.roblox.com/v1/users/${userId}/followers/count`
      ),
      getCount(
        `https://friends.roblox.com/v1/users/${userId}/followings/count`
      ),
      getCount(
        `https://friends.roblox.com/v1/users/${userId}/friends/count`
      )
    ]);

  // ================= AVATAR =================

  let avatar = null;

  try {
    const avatarResponse = await axios.get(
      "https://thumbnails.roblox.com/v1/users/avatar-headshot",
      {
        params: {
          userIds: userId,
          size: "150x150",
          format: "Png",
          isCircular: false
        },
        timeout: 15000
      }
    );

    avatar =
      avatarResponse.data.data?.[0]?.imageUrl || null;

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

// ================= BOT READY =================

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log("Roblox Username Checker Online!");
});

// ================= EVENT MESSAGE =================

client.on("messageCreate", async (message) => {

  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content
    .slice(PREFIX.length)
    .trim()
    .split(/\s+/);

  const command = args.shift()?.toLowerCase();

  // ==========================================
  // COMMAND !CEK
  // ==========================================
  if (command === "cek") {
    const username = args[0];

    if (!username) {
      return message.reply(
        "❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`"
      );
    }

    const loading = await message.reply(
      "🔎 Sedang mengecek username Roblox..."
    );

    try {
      const user = await checkRoblox(username);

      // ================= AVAILABLE =================
      if (!user) {
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("ROBLOX PROFILE CHECKER")
          .setDescription(
            `**${username}**\n\n🟢 **USERNAME AVAILABLE**`
          )
          .setFooter({
            text: "Roblox Username Checker"
          })
          .setTimestamp();

        return loading.edit({
          content: "",
          embeds: [embed]
        });
      }

      // ================= ACCOUNT DATE =================
      const formattedDate = new Date(
        user.created
      ).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric"
      });

      // ================= EMBED =================
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("ROBLOX PROFILE CHECKER")
        .setURL(
          `https://www.roblox.com/users/${user.userId}/profile`
        )
        .setDescription(
          `**[${user.displayName}](https://www.roblox.com/users/${user.userId}/profile)**\n\n🔒 **USERNAME TAKEN**`
        )
        .addFields(
          {
            name: "Username",
            value: user.username,
            inline: false
          },
          {
            name: "User ID",
            value: String(user.userId),
            inline: false
          },
          {
            name: "Account Created",
            value: formattedDate,
            inline: false
          },
          {
            name: "👥 Followers",
            value: formatNumber(user.followers),
            inline: true
          },
          {
            name: "➡️ Following",
            value: formatNumber(user.following),
            inline: true
          },
          {
            name: "🤝 Friends",
            value: formatNumber(user.friends),
            inline: true
          }
        )
        .setFooter({
          text: `Roblox User ID: ${user.userId}`
        })
        .setTimestamp();

      if (user.avatar) {
        embed.setThumbnail(user.avatar);
      }

      await loading.edit({
        content: "",
        embeds: [embed]
      });

    } catch (error) {
      console.error(
        "Roblox Checker Error:",
        error.response?.data || error.message
      );

      await loading.edit(
        "❌ Gagal mengambil data Roblox. Coba lagi nanti."
      );
    }
  }

  // ==========================================
  // COMMAND !avatar
  // ==========================================
  if (command === "avatar") {
    const username = args[0];
    if (!username) {
      return message.reply('Kasih username Roblox-nya dulu. Contoh: `!avatar Builderman`');
    }

    const loadingMsg = await message.reply('🔎 Sedang mengambil data avatar...');

    try {
      // 1. Username → User ID
      const userRes = await axios.post('https://users.roblox.com/v1/usernames/users', {
        usernames: [username],
        excludeBannedUsers: true
      }, { timeout: 15000 });

      if (!userRes.data.data || userRes.data.data.length === 0) {
        return loadingMsg.edit('❌ User Roblox nggak ditemukan.');
      }

      const userId = userRes.data.data[0].id;
      const exactName = userRes.data.data[0].name;

      // 2. Ambil Item Collectible (Limit 100) untuk dihitung total RAP-nya
      const invRes = await axios.get(`https://inventory.roblox.com/v1/users/${userId}/assets/collectibles?sortOrder=Asc&limit=100`, { timeout: 15000 });
      const items = invRes.data.data || [];

      // 3. Hitung Total & Susun List
      let totalHarga = 0;
      const itemList = [];

      for (const item of items) {
        const nama = item.name || 'Unknown';
        const harga = item.recentAveragePrice || 0;

        if (harga > 0) {
          totalHarga += harga;
          itemList.push(`• ${nama} — ${harga.toLocaleString('id-ID')} Robux`);
        }
      }

      // 4. Buat Embed
      const embed = new EmbedBuilder()
        .setTitle(`Avatar Roblox: ${exactName}`)
        .setColor(0x00ff00)
        .setURL(`https://www.roblox.com/users/${userId}/profile`)
        // Pake link thumbnail full body
        .setImage(`https://www.roblox.com/Avatar-thumbnail/image?userId=${userId}&width=420&height=420&format=png`)
        .addFields({
          name: `Item yang Dipakai (${itemList.length})`,
          value: itemList.length
            ? itemList.slice(0, 15).join('\n') +
              (itemList.length > 15 ? `\n...dan ${itemList.length - 15} item lainnya` : '')
            : 'Tidak ada item collectible.',
        })
        .addFields({
          name: '💰 Total Harga (Estimasi RAP)',
          value: `**${totalHarga.toLocaleString('id-ID')} Robux**`,
        })
        .setFooter({ text: 'Harga berdasarkan Recent Average Price, bisa berubah.' })
        .setTimestamp();

      await loadingMsg.edit({ content: '', embeds: [embed] });

    } catch (error) {
      console.error('Error di command avatar:', error.response?.data || error.message);
      await loadingMsg.edit('❌ Waduh, ada error pas ngecek data ke Roblox. Coba lagi nanti.');
    }
  }
});

// ================= LOGIN =================

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}

client.login(TOKEN);
