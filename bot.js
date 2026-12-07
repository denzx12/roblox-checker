
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder
} = require("discord.js");

const axios = require("axios");

// ================= CONFIG =================

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// ================= DISCORD =================

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// ================= FORMAT NUMBER =================

function formatNumber(num) {
  if (num >= 1_000_000_000) {
    return (num / 1_000_000_000)
      .toFixed(1).replace(/\.0$/, "") + "B";
  }

  if (num >= 1_000_000) {
    return (num / 1_000_000)
      .toFixed(1).replace(/\.0$/, "") + "M";
  }

  if (num >= 1_000) {
    return (num / 1_000)
      .toFixed(1).replace(/\.0$/, "") + "k";
  }

  return String(num);
}

// ================= ROBLOX API =================

async function getCount(url) {
  try {
    const response = await axios.get(url, {
      timeout: 10000
    });

    return response.data.count ?? 0;
  } catch {
    return 0;
  }
}

async function checkRoblox(username) {
  // Find Roblox user
  const lookup = await axios.post(
    "https://users.roblox.com/v1/usernames/users",
    {
      usernames: [username],
      excludeBannedUsers: false
    },
    { timeout: 10000 }
  );

  const user = lookup.data.data?.[0];

  // Username not found
  if (!user) {
    return null;
  }

  const userId = user.id;

  // Get profile information
  const profileResponse = await axios.get(
    `https://users.roblox.com/v1/users/${userId}`,
    { timeout: 10000 }
  );

  const profile = profileResponse.data;

  // Get social counts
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

  // Get avatar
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
        timeout: 10000
      }
    );

    avatar = avatarResponse.data.data?.[0]?.imageUrl;
  } catch {}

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

// ================= COMMAND =================

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();

  if (command !== "cek") return;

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
          `**${username}**\n\n🟢 **USERNAME AVAILABLE**\nUsername tidak ditemukan di Roblox.`
        )
        .setFooter({
          text: "Roblox Username Checker"
        })
        .setTimestamp();

      return loading.edit({ content: "", embeds: [embed] });
    }

    // ================= TAKEN =================

    const accountDate = new Date(user.created);

    const formattedDate = accountDate.toLocaleDateString(
      "id-ID",
      {
        day: "numeric",
        month: "long",
        year: "numeric"
      }
    );

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("ROBLOX PROFILE CHECKER")
      .setURL(`https://www.roblox.com/users/${user.userId}/profile`)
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
    console.error(error.response?.data || error.message);

    await loading.edit(
      "❌ Terjadi kesalahan saat mengecek Roblox. Coba lagi nanti."
    );
  }
});

// ================= LOGIN =================

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}

client.login(TOKEN);
