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

// PECAH ARRAY JADI BATCH KECIL
function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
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

// AMBIL AVATAR ROBLOX
async function fetchAvatar(userId, retries = 6) {
  const endpoints = [
    "https://thumbnails.roblox.com/v1/users/avatar",
    "https://thumbnails.roblox.com/v1/users/avatar-bust",
    "https://thumbnails.roblox.com/v1/users/avatar-headshot"
  ];

  for (let attempt = 0; attempt < retries; attempt++) {
    for (const url of endpoints) {
      try {
        const res = await axios.get(url, {
          params: {
            userIds: userId,
            size: "420x420",
            format: "Png",
            isCircular: false
          },
          timeout: 15000
        });

        const data = res.data.data?.[0];

        if (data?.state === "Completed" && data.imageUrl) {
          return data.imageUrl;
        }
      } catch {}
    }

    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  return null;
}

// Satu fungsi buat nentuin harga + status dari satu objek item hasil catalog API.
// Dipisah biar logicnya konsisten antara batch endpoint dan fallback.
function resolveItemPriceStatus(data) {
  const price =
    typeof data.lowestPrice === "number" && data.lowestPrice > 0
      ? data.lowestPrice
      : typeof data.price === "number" && data.price > 0
        ? data.price
        : typeof data.lowestResalePrice === "number" &&
            data.lowestResalePrice > 0
          ? data.lowestResalePrice
          : data.price === 0
            ? 0
            : null;

  let status = "Harga tidak tersedia";

  if (data.priceStatus === "Free" || price === 0) {
    status = "FREE";
  } else if (price !== null) {
    status = `R$ ${formatNumber(price)}`;
  } else if (data.priceStatus === "OffSale") {
    status = "OFF SALE";
  } else if (data.priceStatus === "NoResellers") {
    status = "NO RESELLERS";
  } else if (
    Array.isArray(data.itemRestrictions) &&
    data.itemRestrictions.includes("Limited") &&
    !data.priceStatus
  ) {
    // Limited tanpa priceStatus dan tanpa harga yang kebaca = kemungkinan besar nggak ada reseller aktif
    status = "NO RESELLERS";
  }

  return { price, status };
}

// AMBIL ITEM YANG SEDANG DIPAKAI AVATAR — pakai endpoint BATCH resmi Roblox
// POST https://catalog.roblox.com/v1/catalog/items/details (max 120 item per request)
// Ini gantiin pendekatan lama yang nembak GET /v1/catalog/items/{id}/details satu-satu,
// yang nggak stabil dan sering gagal silent -> selalu balik "Harga tidak tersedia".
async function getAvatarItems(userId) {
  try {
    const wearingRes = await axios.get(
      `https://avatar.roblox.com/v1/users/${userId}/currently-wearing`,
      { timeout: 15000 }
    );

    const assetIds = wearingRes.data.assetIds || [];

    if (!assetIds.length) return [];

    const batches = chunkArray(assetIds, 100);
    const detailMap = new Map();

    for (const batch of batches) {
      try {
        const res = await axios.post(
          "https://catalog.roblox.com/v1/catalog/items/details",
          {
            items: batch.map(id => ({ itemType: "Asset", id }))
          },
          { timeout: 15000 }
        );

        for (const item of res.data.data || []) {
          detailMap.set(item.id, item);
        }
      } catch (error) {
        if (error.response?.status === 429) {
          const retryAfter = Number(
            error.response.headers?.["retry-after"] || 2
          );
          await new Promise(resolve =>
            setTimeout(resolve, retryAfter * 1000 + 300)
          );

          try {
            const retryRes = await axios.post(
              "https://catalog.roblox.com/v1/catalog/items/details",
              { items: batch.map(id => ({ itemType: "Asset", id })) },
              { timeout: 15000 }
            );

            for (const item of retryRes.data.data || []) {
              detailMap.set(item.id, item);
            }
          } catch (retryError) {
            console.warn(
              "[AVATAR ITEMS] Batch retry gagal:",
              retryError.message
            );
          }
        } else {
          console.warn(
            "[AVATAR ITEMS] Batch gagal:",
            error.message
          );
        }
      }
    }

    // Susun ulang sesuai urutan assetIds asli (yang lagi dipakai di avatar)
    return assetIds.map(id => {
      const data = detailMap.get(id);

      if (!data) {
        return {
          id,
          name: `Item ${id}`,
          price: null,
          status: "Harga tidak tersedia"
        };
      }

      const { price, status } = resolveItemPriceStatus(data);

      return {
        id,
        name: data.name || `Item ${id}`,
        price,
        status
      };
    });
  } catch (error) {
    console.warn(
      "[AVATAR ITEMS] Gagal mengambil item:",
      error.message
    );

    return [];
  }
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

  const [followers, following, friends] = await Promise.all([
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

  const [avatar, wearingItems] = await Promise.all([
    fetchAvatar(userId),
    getAvatarItems(userId)
  ]);

  return {
    username: profile.name,
    displayName: profile.displayName,
    userId,
    created: profile.created,
    followers,
    following,
    friends,
    avatar,
    wearingItems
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
  const avatar = await fetchAvatar(userId);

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
          .setTitle("ROBLOX PROFILE CHECKER")
          .setDescription(
            `**${username}**\n\n🟢 **USERNAME AVAILABLE**`
          )
          .setTimestamp();

        return loading.edit({
          content: "",
          embeds: [embed]
        });
      }

      const formattedDate = user.created
        ? new Date(user.created).toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric"
          })
        : "N/A";

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("ROBLOX PROFILE CHECKER")
        .setURL(
          `https://www.roblox.com/users/${user.userId}/profile`
        )
        .setDescription(
          `**[${user.displayName}](https://www.roblox.com/users/${user.userId}/profile)**\n🔒 **USERNAME TAKEN**`
        )
        .addFields(
          {
            name: "Username",
            value: user.username || "N/A",
            inline: true
          },
          {
            name: "User ID",
            value: String(user.userId),
            inline: true
          },
          {
            name: "Account Created",
            value: formattedDate,
            inline: true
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
        );

      // DAFTAR ITEM AVATAR
      const items = user.wearingItems || [];

      if (items.length > 0) {
        const itemList = items.slice(0, 12).map(item => {
          const safeName = String(item.name)
            .replace(/[\r\n]/g, " ")
            .slice(0, 70);

          return `• **${safeName}** — ${item.status}\n[Catalog](https://www.roblox.com/catalog/${item.id})`;
        });

        embed.addFields({
          name: `👕 CURRENT AVATAR ITEMS (${items.length})`,
          value: itemList.join("\n").slice(0, 1024)
        });

        const knownPrices = items
          .filter(item => typeof item.price === "number")
          .map(item => item.price);

        if (knownPrices.length > 0) {
          const total = knownPrices.reduce(
            (sum, price) => sum + price,
            0
          );

          embed.addFields({
            name: "💰 Total Harga yang Berhasil Dibaca",
            value:
              `**R$ ${formatNumber(total)}**\n` +
              `Dari ${knownPrices.length} item yang memiliki data harga.`
          });
        } else {
          embed.addFields({
            name: "💰 Total Harga",
            value: "Data harga item belum tersedia."
          });
        }

        embed.addFields({
          name: "ℹ️ Catatan",
          value:
            "Harga hanya berdasarkan data katalog yang berhasil dibaca. " +
            "Bukan estimasi nilai jual akun atau harga resale Limited."
        });
      } else {
        embed.addFields({
          name: "👕 CURRENT AVATAR ITEMS",
          value: "Item avatar tidak berhasil diambil atau tidak tersedia."
        });
      }

      embed
        .setFooter({
          text: `Roblox User ID: ${user.userId}`
        })
        .setTimestamp();

      if (user.avatar) {
        embed.setImage(user.avatar);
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
              .setDescription(
                `**User ID:** \`${user.userId}\``
              )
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
