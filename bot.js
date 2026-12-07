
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

  const format = (value) =>
    (Math.floor(value * 10) / 10)
      .toFixed(1)
      .replace(/\.0$/, "");

  if (num >= 1_000_000_000)
    return format(num / 1_000_000_000) + "B";

  if (num >= 1_000_000)
    return format(num / 1_000_000) + "M";

  if (num >= 1_000)
    return format(num / 1_000) + "k";

  return String(num);
}

// ================= ROBLOX API =================

async function getCount(url) {
  try {
    const response = await axios.get(url, {
      timeout: 15000
    });

    const count = response.data.count;

    return typeof count === "number" ? count : null;

  } catch (error) {
    console.error("Count API error:", error.message);
    return null;
  }
}

// ================= CHECK USERNAME =================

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
    console.error("Avatar error:", error.message);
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

// ================= COMMAND !CEK =================

client.on("messageCreate", async (message) => {

  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content
    .slice(PREFIX.length)
    .trim()
    .split(/\s+/);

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

    const accountDate = new Date(user.created);

    const formattedDate = accountDate.toLocaleDateString(
      "id-ID",
      {
        day: "numeric",
        month: "long",
        year: "numeric"
      }
    );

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
});

// ================= LOGIN =================

if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}

client.login(TOKEN);
