
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");

const axios = require("axios");

const TOKEN = process.env.TOKEN;
const ALLOWED_GUILD = process.env.ALLOWED_GUILD;

const activeJobs = new Map();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// ==============================
// ROBLOX API
// ==============================

async function checkRobloxUsername(username) {
  try {
    const res = await axios.get(
      "https://auth.roblox.com/v1/usernames/validate",
      {
        params: {
          username,
          birthday: "1990-01-01",
          context: "Signup",
        },
        timeout: 10000,
      }
    );

    return {
      code: res.data.code,
      message: res.data.message,
    };
  } catch (err) {
    return {
      code: -1,
      message: err.response
        ? `API error: ${err.response.status}`
        : "Network error",
    };
  }
}

async function getRobloxUserId(username) {
  try {
    const res = await axios.post(
      "https://users.roblox.com/v1/usernames/users",
      {
        usernames: [username],
        excludeBannedUsers: false,
      },
      { timeout: 10000 }
    );

    return res.data?.data?.[0]?.id || null;
  } catch {
    return null;
  }
}

async function getRobloxProfile(userId) {
  try {
    const res = await axios.get(
      `https://users.roblox.com/v1/users/${userId}`,
      { timeout: 10000 }
    );

    return res.data;
  } catch {
    return null;
  }
}

async function getRobloxAvatar(userId) {
  try {
    const res = await axios.get(
      "https://thumbnails.roblox.com/v1/users/avatar-headshot",
      {
        params: {
          userIds: userId,
          size: "420x420",
          format: "Png",
          isCircular: false,
        },
        timeout: 10000,
      }
    );

    return res.data?.data?.[0]?.imageUrl || null;
  } catch {
    return null;
  }
}

async function getRobloxCount(userId, type) {
  try {
    const res = await axios.get(
      `https://friends.roblox.com/v1/users/${userId}/${type}/count`,
      { timeout: 10000 }
    );

    return res.data?.count ?? "Tidak tersedia";
  } catch {
    return "Tidak tersedia";
  }
}

async function getRobloxStats(userId) {
  const [followers, following, friends, profile, avatar] =
    await Promise.all([
      getRobloxCount(userId, "followers"),
      getRobloxCount(userId, "followings"),
      getRobloxCount(userId, "friends"),
      getRobloxProfile(userId),
      getRobloxAvatar(userId),
    ]);

  return {
    followers,
    following,
    friends,
    profile,
    avatar,
  };
}

// ==============================
// PROFILE EMBED
// ==============================

async function createRobloxEmbed(username) {
  const result = await checkRobloxUsername(username);

  if (result.code === 0) {
    return new EmbedBuilder()
      .setColor(0x00ff88)
      .setTitle("AVAILABLE")
      .setDescription(
        `✨ **${username}**\nUsername belum digunakan dan tersedia menurut Roblox.`
      )
      .setFooter({ text: "ROBLOX PROFILE CHECKER" })
      .setTimestamp();
  }

  if (result.code === 1) {
    const userId = await getRobloxUserId(username);

    if (!userId) {
      return new EmbedBuilder()
        .setColor(0xff3333)
        .setTitle("USERNAME TAKEN")
        .setDescription(
          `Username **${username}** sudah digunakan, tetapi data profil gagal dimuat.`
        )
        .setTimestamp();
    }

    const stats = await getRobloxStats(userId);

    const profile = stats.profile;
    const created = profile?.created
      ? new Date(profile.created).toLocaleDateString("id-ID", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "Tidak tersedia";

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setAuthor({
        name: "ROBLOX PROFILE CHECKER",
      })
      .setTitle(profile?.displayName || username)
      .setDescription(
        `🔒 **USERNAME TAKEN**\n` +
        `Username: **${profile?.name || username}**\n` +
        `User ID: \`${userId}\`\n` +
        `Account Created: **${created}**`
      )
      .addFields(
        {
          name: "👥 Followers",
          value: `**${stats.followers}**`,
          inline: true,
        },
        {
          name: "➡️ Following",
          value: `**${stats.following}**`,
          inline: true,
        },
        {
          name: "🤝 Friends",
          value: `**${stats.friends}**`,
          inline: true,
        }
      )
      .setURL(
        `https://www.roblox.com/users/${userId}/profile`
      )
      .setFooter({
        text: `Roblox User ID: ${userId}`,
      })
      .setTimestamp();

    if (stats.avatar) {
      embed.setThumbnail(stats.avatar);
    }

    return embed;
  }

  const errors = {
    2: "Username ini difilter oleh Roblox.",
    3: "Format username tidak valid.",
  };

  return new EmbedBuilder()
    .setColor(0xff8800)
    .setTitle("⚠️ INVALID USERNAME")
    .setDescription(
      `**${username}**\n${errors[result.code] || result.message || "Tidak dapat mengecek username."}`
    )
    .setFooter({ text: "ROBLOX PROFILE CHECKER" })
    .setTimestamp();
}

// ==============================
// BULK CHECK
// ==============================

async function checkBatchRoblox(usernames) {
  return Promise.all(
    usernames.map(async (username) => ({
      username,
      result: await checkRobloxUsername(username),
    }))
  );
}

// ==============================
// READY
// ==============================

client.once("ready", () => {
  console.log(`✅ Bot nyala sebagai ${client.user.tag}`);
});

// ==============================
// !CEK
// ==============================

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!cek")) return;

  const username = message.content.slice(4).trim();

  if (!username) {
    return message.reply(
      "❓ Gunakan: `!cek <username_roblox>`"
    );
  }

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xff0000)
          .setTitle("INVALID USERNAME")
          .setDescription(
            "Username harus 3–20 karakter dan hanya boleh berisi huruf, angka, serta underscore."
          ),
      ],
    });
  }

  const checking = await message.reply(
    "🔍 Sedang mengambil informasi Roblox..."
  );

  try {
    const embed = await createRobloxEmbed(username);

    await checking.edit({
      content: "",
      embeds: [embed],
    });
  } catch (err) {
    console.error(err);

    await checking.edit({
      content: "⚠️ Gagal mengambil informasi Roblox. Coba lagi nanti.",
    });
  }
});

// ==============================
// !BULK
// ==============================

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.guild?.id !== ALLOWED_GUILD) return;
  if (!message.content.startsWith("!bulk")) return;

  const guildId = message.guild.id;
  const jobKey = `roblox_${guildId}`;

  if (activeJobs.has(jobKey)) {
    return message.reply(
      "⚠️ Masih ada bulk Roblox yang berjalan. Tekan Stop dulu."
    );
  }

  const attachment = message.attachments.first();

  if (
    !attachment ||
    !attachment.name.toLowerCase().endsWith(".txt")
  ) {
    return message.reply(
      "📎 Lampirkan file `.txt` berisi username, satu per baris."
    );
  }

  let lines;

  try {
    const res = await axios.get(attachment.url, {
      timeout: 15000,
      responseType: "text",
    });

    lines = res.data
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return message.reply("❌ Gagal membaca file TXT.");
  }

  if (lines.length > 20000) {
    return message.reply(
      "❌ Maksimal 20.000 username per file."
    );
  }

  const job = { stop: false };
  activeJobs.set(jobKey, job);

  const stopButton = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`stop_roblox_${guildId}`)
      .setLabel("Stop")
      .setEmoji("⏹️")
      .setStyle(ButtonStyle.Danger)
  );

  const processing = await message.reply({
    content: `🔍 Memeriksa **${lines.length}** username Roblox...`,
    components: [stopButton],
  });

  const available = [];
  const taken = [];
  const errors = [];

  const BATCH_SIZE = 5;
  let stopped = false;

  try {
    for (let i = 0; i < lines.length; i += BATCH_SIZE) {
      if (job.stop) {
        stopped = true;
        break;
      }

      const slice = lines.slice(i, i + BATCH_SIZE);

      const valid = slice.filter((u) =>
        /^[a-zA-Z0-9_]{3,20}$/.test(u)
      );

      errors.push(
        ...slice.filter(
          (u) => !/^[a-zA-Z0-9_]{3,20}$/.test(u)
        )
      );

      const results = await checkBatchRoblox(valid);

      for (const { username, result } of results) {
        if (result.code === 0) {
          available.push(username);
        } else if (result.code === 1) {
          taken.push(username);
        } else {
          errors.push(username);
        }
      }

      const checked = available.length + taken.length + errors.length;

      if (checked % 100 === 0 || i + BATCH_SIZE >= lines.length) {
        await processing.edit({
          content: `🔍 Progress: **${Math.min(i + BATCH_SIZE, lines.length)}/${lines.length}** username diperiksa...`,
          components: [stopButton],
        });
      }

      await new Promise((resolve) =>
        setTimeout(resolve, 300)
      );
    }

    const checkedCount =
      available.length + taken.length + errors.length;

    const output = [
      "=== ROBLOX USERNAME CHECKER ===",
      `Total: ${checkedCount}`,
      `Available: ${available.length}`,
      `Taken: ${taken.length}`,
      `Error: ${errors.length}`,
      "",
      `AVAILABLE (${available.length}):`,
      ...available,
      "",
      `TAKEN (${taken.length}):`,
      ...taken,
      "",
      `ERROR (${errors.length}):`,
      ...errors,
    ].join("\n");

    const file = new AttachmentBuilder(
      Buffer.from(output, "utf-8"),
      { name: "hasil_roblox.txt" }
    );

    await processing.edit({
      content: stopped
        ? `🛑 Bulk dihentikan. Diperiksa: **${checkedCount}/${lines.length}** | Available: **${available.length}**`
        : `✅ Selesai! Available: **${available.length}** | Taken: **${taken.length}** | Error: **${errors.length}**`,
      components: [],
      files: [file],
    });
  } catch (err) {
    console.error(err);

    await processing.edit({
      content: "⚠️ Bulk checker mengalami error.",
      components: [],
    });
  } finally {
    activeJobs.delete(jobKey);
  }
});

// ==============================
// STOP BUTTON
// ==============================

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton()) return;

  const guildId = interaction.guildId;

  if (interaction.customId !== `stop_roblox_${guildId}`) {
    return;
  }

  const job = activeJobs.get(`roblox_${guildId}`);

  if (!job) {
    return interaction.reply({
      content: "⚠️ Tidak ada proses bulk yang berjalan.",
      ephemeral: true,
    });
  }

  job.stop = true;

  await interaction.reply({
    content: "🛑 Perintah Stop diterima.",
    ephemeral: true,
  });
});

// ==============================
// LOGIN
// ==============================

if (!TOKEN) {
  throw new Error("TOKEN belum diatur di environment variables.");
}

client.login(TOKEN);
