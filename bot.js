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

// =====================================================================
// CSRF TOKEN HANDLING
// Hampir semua endpoint POST Roblox (termasuk catalog items/details)
// WAJIB ada header x-csrf-token, walau tanpa login/cookie sekalipun.
// Request pertama tanpa token akan selalu kena 403, tapi response 403
// itu nyertain token yang valid lewat header "x-csrf-token". Jadi:
// coba request -> kalau 403 dan ada token di header -> simpan token ->
// retry sekali pakai token itu. Token dicache supaya request berikutnya
// nggak perlu bolak-balik lagi, kecuali token-nya expired/rotate (nanti
// bakal 403 lagi dan otomatis di-refresh).
// =====================================================================
let cachedCsrfToken = null;

async function postRoblox(url, data, timeout = 15000) {
  const headers = {};
  if (cachedCsrfToken) headers["x-csrf-token"] = cachedCsrfToken;

  try {
    return await axios.post(url, data, { timeout, headers });
  } catch (error) {
    const freshToken = error.response?.headers?.["x-csrf-token"];

    if (error.response?.status === 403 && freshToken) {
      cachedCsrfToken = freshToken;

      return axios.post(url, data, {
        timeout,
        headers: { "x-csrf-token": cachedCsrfToken }
      });
    }

    throw error;
  }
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

// NENTUIN HARGA + STATUS DARI SATU OBJEK ITEM CATALOG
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

  const priceStatus = String(data.priceStatus || "");

  let status = "Tidak di Katalog / Default";

  if (priceStatus === "Free" || price === 0) {
    status = "FREE";
  } else if (price !== null) {
    status = `R$ ${formatNumber(price)}`;
  } else if (priceStatus === "OffSale") {
    status = "OFF SALE";
  } else if (priceStatus === "NoResellers") {
    status = "NO RESELLERS";
  } else if (
    Array.isArray(data.itemRestrictions) &&
    data.itemRestrictions.includes("Limited")
  ) {
    status = "NO RESELLERS";
  }

  return { price, status };
}

// AMBIL ITEM YANG SEDANG DIPAKAI AVATAR (BATCH + CSRF + FALLBACK)
async function getAvatarItems(userId) {
  let assetIds = [];

  // 1) currently-wearing
  try {
    const wearingRes = await axios.get(
      `https://avatar.roblox.com/v1/users/${userId}/currently-wearing`,
      { timeout: 15000 }
    );

    assetIds = wearingRes.data.assetIds || [];
  } catch {}

  // 2) Fallback v4 kalau kosong
  if (!assetIds.length) {
    try {
      const v4Res = await axios.get(
        `https://avatar.roblox.com/v4/avatar/users/${userId}`,
        {
          params: { selectionTypes: "Avatar" },
          timeout: 15000
        }
      );

      const assets =
        v4Res.data?.avatarModel?.assets ||
        v4Res.data?.assets ||
        [];

      assetIds = assets.map(a => a.id).filter(Boolean);
    } catch (err) {
      console.warn("[AVATAR ITEMS] v4 fallback gagal:", err.message);
    }
  }

  if (!assetIds.length) return [];

  const batches = chunkArray(assetIds, 100);
  const detailMap = new Map();

  for (const batch of batches) {
    try {
      const res = await postRoblox(
        "https://catalog.roblox.com/v1/catalog/items/details",
        { items: batch.map(id => ({ itemType: "Asset", id })) }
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
          const retryRes = await postRoblox(
            "https://catalog.roblox.com/v1/catalog/items/details",
            { items: batch.map(id => ({ itemType: "Asset", id })) }
          );

          for (const item of retryRes.data.data || []) {
            detailMap.set(item.id, item);
          }
        } catch (retryError) {
          console.warn(
            "[AVATAR ITEMS] Batch retry gagal:",
            retryError.response?.status,
            retryError.message
          );
        }
      } else {
        console.warn(
          "[AVATAR ITEMS] Batch gagal:",
          error.response?.status,
          error.message
        );
      }
    }
  }

  return assetIds.map(id => {
    const data = detailMap.get(id);

    if (!data) {
      return {
        id,
        name: `Item ${id}`,
        price: null,
        status: "Tidak di Katalog / Default"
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

      // DAFTAR ITEM AVATAR (RAPI + AMAN 1024 KARAKTER)
      const items = user.wearingItems || [];

      if (items.length > 0) {
        const lines = items.map((item, idx) => {
          const safeName = String(item.name || `Item ${item.id}`)
            .replace(/[\r\n]+/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 55);

          const statusText =
            item.status === "Tidak di Katalog / Default"
              ? "`Default / Non-Katalog`"
              : `\`${item.status}\``;

          return `${idx + 1}. **${safeName}** — ${statusText}\n<https://www.roblox.com/catalog/${item.id}>`;
        });

        let itemField = "";
        let shown = 0;

        for (const line of lines) {
          if ((itemField + line + "\n").length > 980) break;
          itemField += line + "\n";
          shown++;
        }

        if (shown < items.length) {
          itemField += `\n… dan **${items.length - shown}** item lainnya.`;
        }

        embed.addFields({
          name: `👕 CURRENT AVATAR ITEMS (${items.length})`,
          value: itemField.trim(),
          inline: false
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
            name: "💰 Total Harga Kostum",
            value:
              `**R$ ${formatNumber(total)}**\n` +
              `Dihitung dari ${knownPrices.length}/${items.length} item yang harganya terbaca.`,
            inline: false
          });
        } else {
          embed.addFields({
            name: "💰 Total Harga Kostum",
            value: "Tidak ada item yang harganya berhasil dibaca.",
            inline: false
          });
        }

        embed.addFields({
          name: "ℹ️ Catatan",
          value:
            "Harga berdasarkan data katalog Roblox. Item default / off sale / no resellers tidak dihitung sebagai harga jual.",
          inline: false
        });
      } else {
        embed.addFields({
          name: "👕 CURRENT AVATAR ITEMS",
          value: "Item avatar tidak berhasil diambil atau tidak tersedia.",
          inline: false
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

      let usernames = textContent
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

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
