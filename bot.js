const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  Collection,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require("discord.js");

const axios = require("axios");

const TOKEN = process.env.TOKEN;
const PREFIX = "!";

// Channel khusus hasil !bulk
const TARGET_CHANNEL_ID = "1576237013957484556";

const ALLOWED_GUILD = process.env.ALLOWED_GUILD
  ? process.env.ALLOWED_GUILD.trim()
  : null;

const cooldowns = new Collection();
const COOLDOWN_TIME = 15000;
const activeJobs = new Collection();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// FORMAT ANGKA
function formatNumber(num) {
  if (typeof num !== "number") return "N/A";
  return num.toLocaleString("id-ID");
}

// PROGRESS BAR
function makeProgressBar(current, total, size = 20) {
  const ratio = total > 0 ? current / total : 0;
  const filled = Math.round(ratio * size);
  const bar = "█".repeat(filled) + "░".repeat(size - filled);
  const pct = Math.floor(ratio * 100);

  return `\`[${bar}]\` **${pct}%** • \`${current}/${total}\``;
}

// HITUNG UMUR AKUN (TAHUN + BULAN) DARI TANGGAL DIBUAT
function getAccountAge(createdIso) {
  const created = new Date(createdIso);
  const now = new Date();

  let years = now.getFullYear() - created.getFullYear();
  let months = now.getMonth() - created.getMonth();

  if (now.getDate() < created.getDate()) months--;
  if (months < 0) {
    years--;
    months += 12;
  }

  const parts = [];
  if (years > 0) parts.push(`${years} tahun`);
  if (months > 0 || years === 0) parts.push(`${months} bulan`);

  return parts.join(" ");
}

// AMBIL JUMLAH FOLLOWERS / FOLLOWING / FRIENDS
async function getCount(url) {
  try {
    const response = await axios.get(url, { timeout: 15000 });
    return response.data.count ?? null;
  } catch {
    return null;
  }
}

// AMBIL JUMLAH GROUP YANG DIIKUTI
async function getGroupCount(userId) {
  try {
    const res = await axios.get(
      `https://groups.roblox.com/v2/users/${userId}/groups/roles`,
      { timeout: 15000 }
    );
    return Array.isArray(res.data.data) ? res.data.data.length : null;
  } catch {
    return null;
  }
}

// AMBIL GAMBAR THUMBNAIL ROBLOX DARI SATU ENDPOINT SPESIFIK
async function fetchThumbnail(userId, endpoint, size, retries = 4) {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await axios.get(
        `https://thumbnails.roblox.com/v1/users/${endpoint}`,
        {
          params: {
            userIds: userId,
            size,
            format: "Png",
            isCircular: false
          },
          timeout: 15000
        }
      );

      const data = res.data.data?.[0];

      if (data?.state === "Completed" && data.imageUrl) {
        return data.imageUrl;
      }
    } catch {}

    await new Promise(resolve => setTimeout(resolve, 1200));
  }

  return null;
}

// VERSI LENGKAP UNTUK !CEK
async function checkRobloxFull(username) {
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

  let profile;

  try {
    profile = (
      await axios.get(
        `https://users.roblox.com/v1/users/${userId}`,
        { timeout: 15000 }
      )
    ).data;
  } catch {
    profile = (
      await axios.get(
        `https://users.roproxy.com/v1/users/${userId}`,
        { timeout: 15000 }
      )
    ).data;
  }

  const [followers, following, friends, groups] = await Promise.all([
    getCount(
      `https://friends.roblox.com/v1/users/${userId}/followers/count`
    ),
    getCount(
      `https://friends.roblox.com/v1/users/${userId}/followings/count`
    ),
    getCount(
      `https://friends.roblox.com/v1/users/${userId}/friends/count`
    ),
    getGroupCount(userId)
  ]);

  const [fullAvatar, headshot] = await Promise.all([
    fetchThumbnail(userId, "avatar", "420x420"),
    fetchThumbnail(userId, "avatar-headshot", "150x150")
  ]);

  return {
    username: profile.name,
    displayName: profile.displayName,
    userId,
    created: profile.created,
    isBanned: !!profile.isBanned,
    hasVerifiedBadge: !!profile.hasVerifiedBadge,
    followers,
    following,
    friends,
    groups,
    fullAvatar,
    headshot
  };
}

// VERSI RINGKAS UNTUK !BULK
async function checkRobloxAvatarOnly(username) {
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
  const avatar = await fetchThumbnail(userId, "avatar", "420x420");

  return {
    username: user.name,
    displayName: user.displayName || user.name,
    userId,
    avatar
  };
}

// DOWNLOAD FILE TXT
async function downloadTextFile(attachment) {
  const urls = [attachment.proxyURL, attachment.url].filter(Boolean);

  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; RobloxCheckerBot/1.0)"
  };

  let lastErr = null;

  for (const url of urls) {
    try {
      const res = await axios.get(url, {
        responseType: "arraybuffer",
        headers,
        timeout: 15000
      });

      const buf = Buffer.isBuffer(res.data)
        ? res.data
        : Buffer.from(res.data);

      return buf.toString("utf8").replace(/^\uFEFF/, "");
    } catch (error) {
      lastErr = error;
    }
  }

  throw new Error(
    `Gagal download file attachment: ${lastErr?.message || "unknown"}`
  );
}

// BOT READY
client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`TARGET_CHANNEL_ID: ${TARGET_CHANNEL_ID}`);
  console.log(`ALLOWED_GUILD: ${ALLOWED_GUILD || "(semua server)"}`);
});

// STOP BUTTON
client.on("interactionCreate", async interaction => {
  if (!interaction.isButton()) return;
  if (!interaction.customId.startsWith("stop_bulk_")) return;

  const userId = interaction.customId.replace("stop_bulk_", "");

  if (interaction.user.id !== userId) {
    return interaction.reply({
      content: "❌ Tombol ini bukan punya lu!",
      ephemeral: true
    });
  }

  if (!activeJobs.has(userId)) {
    return interaction.reply({
      content: "❌ Tidak ada proses `!bulk` yang sedang berjalan.",
      ephemeral: true
    });
  }

  activeJobs.delete(userId);

  await interaction.reply({
    content: "🛑 Sinyal stop diterima!",
    ephemeral: true
  });
});

// COMMAND HANDLER
client.on("messageCreate", async message => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  if (ALLOWED_GUILD && message.guildId !== ALLOWED_GUILD) return;

  const args = message.content
    .slice(PREFIX.length)
    .trim()
    .split(/\s+/);

  const command = args.shift()?.toLowerCase();

  // !STOP
  if (command === "stop") {
    if (activeJobs.has(message.author.id)) {
      activeJobs.delete(message.author.id);
      return message.reply("🛑 Sinyal stop diterima!");
    }

    return message.reply(
      "❌ Lu nggak sedang menjalankan proses `!bulk`."
    );
  }

  // COOLDOWN
  const allCommands = ["cek", "bulk"];

  if (allCommands.includes(command)) {
    if (cooldowns.has(message.author.id)) {
      const expirationTime =
        cooldowns.get(message.author.id) + COOLDOWN_TIME;

      if (Date.now() < expirationTime) {
        const timeLeft = (expirationTime - Date.now()) / 1000;

        return message.reply(
          `⏳ Tunggu **${timeLeft.toFixed(1)} detik** lagi.`
        );
      }
    }

    cooldowns.set(message.author.id, Date.now());

    setTimeout(
      () => cooldowns.delete(message.author.id),
      COOLDOWN_TIME
    );
  }

  // =====================================
  // !CEK
  // =====================================
  if (command === "cek") {
    const username = args[0];

    if (!username) {
      return message.reply(
        "❌ Masukkan username Roblox!\nContoh: `!cek haz3mn`"
      );
    }

    const loading = await message.reply(
      "🔎 Sedang mengecek profil Roblox..."
    );

    try {
      const user = await checkRobloxFull(username);

      if (!user) {
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("🔍 ROBLOX PROFILE CHECKER")
          .setDescription(
            `**${username}**\n\n🟢 **USERNAME AVAILABLE**\nUsername ini belum dipakai siapa pun.`
          )
          .setTimestamp()
          .setFooter({ text: "Roblox Profile Checker" });

        return loading.edit({
          content: "",
          embeds: [embed]
        });
      }

      const createdDate = new Date(user.created);
      const createdUnix = Math.floor(createdDate.getTime() / 1000);
      const accountAge = getAccountAge(user.created);

      const nameLine = `**${user.displayName}**${
        user.hasVerifiedBadge ? " 🛡️" : ""
      } \`@${user.username}\``;

      const embed = new EmbedBuilder()
        .setColor(user.isBanned ? 0xe74c3c : 0x5865f2)
        .setTitle("🔍 ROBLOX PROFILE CHECKER")
        .setURL(`https://www.roblox.com/users/${user.userId}/profile`)
        .setDescription(
          `${nameLine}\n🔒 **USERNAME TAKEN**` +
            (user.isBanned
              ? "\n\n⚠️ **Akun ini sudah di-banned/terminated.**"
              : "")
        )
        .addFields(
          {
            name: "🆔 User ID",
            value: `\`${user.userId}\``,
            inline: true
          },
          {
            name: "📅 Dibuat",
            value: `<t:${createdUnix}:D>`,
            inline: true
          },
          {
            name: "⏳ Umur Akun",
            value: accountAge || "< 1 bulan",
            inline: true
          },
          {
            name: "👥 Followers",
            value: `**${formatNumber(user.followers)}**`,
            inline: true
          },
          {
            name: "➡️ Following",
            value: `**${formatNumber(user.following)}**`,
            inline: true
          },
          {
            name: "🤝 Friends",
            value: `**${formatNumber(user.friends)}**`,
            inline: true
          },
          {
            name: "🏷️ Groups",
            value: `**${formatNumber(user.groups)}**`,
            inline: true
          },
          {
            name: "🔗 Profil",
            value: `[Buka di Roblox](https://www.roblox.com/users/${user.userId}/profile)`,
            inline: true
          }
        )
        .setFooter({
          text: `Diminta oleh ${message.author.username} • User ID: ${user.userId}`,
          iconURL: message.author.displayAvatarURL()
        })
        .setTimestamp();

      if (user.headshot) {
        embed.setThumbnail(user.headshot);
      }

      if (user.fullAvatar) {
        embed.setImage(user.fullAvatar);
      }

      await loading.edit({
        content: "",
        embeds: [embed]
      });

    } catch (error) {
      console.error("ROBLOX CHECKER ERROR:", error);

      await loading.edit(
        `❌ Gagal mengambil data.\n\`${error.message}\``
      );
    }
  }

  // =====================================
  // !BULK
  // =====================================
  if (command === "bulk") {
    if (activeJobs.has(message.author.id)) {
      return message.reply(
        "⚠️ Lu masih punya proses `!bulk` yang jalan."
      );
    }

    let attachment = message.attachments.first();

    if (!attachment && message.reference) {
      const repliedMessage = await message.fetchReference();
      attachment = repliedMessage.attachments.first();
    }

    if (!attachment || !attachment.name.endsWith(".txt")) {
      return message.reply(
        "❌ Kirim file `.txt` bersama command `!bulk`."
      );
    }

    const stopButton = new ButtonBuilder()
      .setCustomId(`stop_bulk_${message.author.id}`)
      .setLabel("Stop")
      .setEmoji("🛑")
      .setStyle(ButtonStyle.Danger);

    const row = new ActionRowBuilder().addComponents(stopButton);

    const loading = await message.reply({
      content: "✅ File diterima! Memproses daftar username.",
      components: [row]
    });

    try {
      activeJobs.set(message.author.id, true);

      const textContent = await downloadTextFile(attachment);

      // Hanya username publik, bukan password/cookie/IP.
      let usernames = textContent
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

      // Tolak baris yang mengandung data kredensial.
      if (usernames.some(line => line.includes(":"))) {
        activeJobs.delete(message.author.id);

        return loading.edit({
          content:
            "❌ File ditolak. Gunakan daftar username publik saja, " +
            "satu username per baris; jangan sertakan password, cookie, atau IP.",
          components: []
        });
      }

      usernames = [
        ...new Set(usernames.map(username => username.toLowerCase()))
      ];

      if (usernames.length === 0) {
        activeJobs.delete(message.author.id);

        return loading.edit({
          content: "❌ File `.txt` kosong.",
          components: []
        });
      }

      if (usernames.length > 1000) {
        usernames = usernames.slice(0, 1000);

        await message.channel.send(
          "⚠️ File lebih dari 1000 nama. Hanya 1000 username pertama yang diproses."
        );
      }

      // AMBIL CHANNEL TUJUAN
      let targetChannel;

      try {
        targetChannel = await client.channels.fetch(
          TARGET_CHANNEL_ID
        );
      } catch {
        activeJobs.delete(message.author.id);

        return loading.edit({
          content:
            `❌ Bot tidak dapat mengakses channel tujuan (${TARGET_CHANNEL_ID}). ` +
            "Pastikan bot sudah bergabung ke server tujuan dan memiliki izin View Channel, Send Messages, dan Embed Links.",
          components: []
        });
      }

      if (
        !targetChannel ||
        !targetChannel.isTextBased() ||
        !targetChannel.guild
      ) {
        activeJobs.delete(message.author.id);

        return loading.edit({
          content: "❌ Channel tujuan tidak valid.",
          components: []
        });
      }

      await loading.edit({
        content:
          `${makeProgressBar(0, usernames.length)}\n` +
          `⏳ Memproses ${usernames.length} username...`,
        components: [row]
      });

      let sent = 0;
      let notFound = 0;
      let lastProgressUpdate = 0;

      const PROGRESS_INTERVAL = 2500;

      for (let i = 0; i < usernames.length; i++) {
        if (!activeJobs.has(message.author.id)) {
          await loading.edit({
            content:
              `🛑 Proses dibatalkan di ${i}/${usernames.length}.\n` +
              makeProgressBar(i, usernames.length),
            components: []
          }).catch(() => {});

          return;
        }

        const name = usernames[i];

        try {
          const user = await checkRobloxAvatarOnly(name);

          if (!user) {
            notFound++;
          } else {
            const embed = new EmbedBuilder()
              .setColor(0x5865f2)
              .setAuthor({
                name: user.displayName,
                iconURL: user.avatar || undefined,
                url: `https://www.roblox.com/users/${user.userId}/profile`
              })
              .setTitle(`@${user.username}`)
              .setURL(
                `https://www.roblox.com/users/${user.userId}/profile`
              )
              .setDescription(`**User ID:** \`${user.userId}\``)
              .setFooter({
                text: `Roblox User ID: ${user.userId}`
              })
              .setTimestamp();

            if (user.avatar) {
              embed.setImage(user.avatar);
            }

            await targetChannel.send({
              embeds: [embed]
            });

            sent++;

            await new Promise(resolve => setTimeout(resolve, 700));
          }

        } catch (err) {
          if (err.response?.status === 429) {
            const retryAfter =
              err.response.headers?.["retry-after"] || 3;

            await new Promise(resolve =>
              setTimeout(
                resolve,
                Number(retryAfter) * 1000 + 500
              )
            );

            i--;
            continue;
          }

          console.warn(
            `[BULK] Gagal memproses ${name}:`,
            err.message
          );
        }

        if (
          Date.now() - lastProgressUpdate >= PROGRESS_INTERVAL ||
          i === usernames.length - 1
        ) {
          lastProgressUpdate = Date.now();

          await loading.edit({
            content:
              `${makeProgressBar(i + 1, usernames.length)}\n` +
              `⏳ Memproses... • ✅ ${sent} terkirim • ❌ ${notFound} tidak ditemukan`,
            components: [row]
          }).catch(() => {});
        }
      }

      activeJobs.delete(message.author.id);

      await loading.edit({
        content:
          `✅ Pengecekan selesai!\n` +
          `${makeProgressBar(usernames.length, usernames.length)}\n` +
          `📤 **${sent}** avatar terkirim ke <#${TARGET_CHANNEL_ID}>, ` +
          `**${notFound}** username tidak ditemukan.`,
        components: []
      }).catch(() => {});

    } catch (error) {
      activeJobs.delete(message.author.id);

      console.error("BULK ERROR:", error);

      await loading.edit({
        content:
          `❌ Gagal memproses file.\n\`${error.message}\``,
        components: []
      }).catch(() => {});
    }
  }
});

// CEK TOKEN
if (!TOKEN) {
  console.error("TOKEN belum diatur!");
  process.exit(1);
}

// LOGIN BOT
client.login(TOKEN);
