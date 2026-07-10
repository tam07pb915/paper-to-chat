// background.js — Handle webhook posting and optional Gemini API summarization

// Gemini のモデルは頻繁に世代交代し，古いモデルは新規ユーザーには
// 提供されなくなる（"no longer available to new users"）。モデル名を
// 決め打ちすると鍵を作り直すたびに壊れるため，そのキーで実際に使える
// モデルを ListModels API から取得して選ぶ。
let cachedModel = null;

/**
 * Map an HTTP status from the Gemini API to a short Japanese message a
 * seminar student can act on.
 */
function geminiErrorMessage(status) {
  if (status === 400) return "APIキーが正しくない可能性があります（400）";
  if (status === 403) return "APIキーが無効か，権限がありません（403）";
  if (status === 404) return "利用できるモデルが見つかりません（404）";
  if (status === 429) return "無料枠の上限に達しました。少し待って再試行してください（429）";
  return `Gemini APIエラー（HTTP ${status}）`;
}

/**
 * List model IDs callable with this API key that support text generation.
 */
async function listModels(apiKey) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
  );
  if (!res.ok) {
    console.error("Gemini ListModels error:", res.status, await res.text());
    throw new Error(geminiErrorMessage(res.status));
  }
  const data = await res.json();
  return (data.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));
}

/**
 * Score a model so free-tier-friendly Flash-Lite / Flash rank first and
 * paid-only Pro or deprecated/experimental variants rank last.
 */
function rankModel(id) {
  let score = 0;
  if (id.includes("flash-lite")) score += 100; // 最安・無料枠
  else if (id.includes("flash")) score += 80; // 無料枠
  else if (id.includes("pro")) score += 20; // 通常は有料
  if (/preview|exp/.test(id)) score -= 10; // 安定版を優先
  if (/gemini-(1\.5|2\.0|2\.5)/.test(id)) score -= 5; // 新しい世代を優先
  return score;
}

/**
 * Pick the best available model for this key. Cached across calls.
 */
async function pickModel(apiKey) {
  if (cachedModel) return cachedModel;
  const models = await listModels(apiKey);
  if (models.length === 0) throw new Error("このAPIキーで使えるモデルがありません");
  models.sort((a, b) => rankModel(b) - rankModel(a));
  cachedModel = models[0];
  console.log("Gemini model selected:", cachedModel);
  return cachedModel;
}

/**
 * Generate a short summary of the paper using Gemini API (free tier).
 * Returns null if API key is not set or on error.
 */
async function generateSummary(metadata, apiKey) {
  if (!apiKey) return null;

  const hasFullText = metadata.fulltext && metadata.fulltext.length > 500;

  const prompt = hasFullText
    ? `以下の学術論文の全文をもとに，日本語で4〜5文の解説を書いてください。研究の背景・目的，方法，主な結果，示唆を含めてください。専門用語はそのまま使って構いません。

タイトル: ${metadata.title}
著者: ${metadata.authors?.join(", ") || "不明"}
ジャーナル: ${metadata.journal || "不明"}
年: ${metadata.year || "不明"}

本文:
${metadata.fulltext}`
    : `以下の学術論文の情報をもとに，日本語で3〜4文の簡潔な解説を書いてください。専門用語はそのまま使って構いません。研究の目的，方法，主な知見を含めてください。

タイトル: ${metadata.title}
著者: ${metadata.authors?.join(", ") || "不明"}
ジャーナル: ${metadata.journal || "不明"}
年: ${metadata.year || "不明"}
アブストラクト: ${metadata.abstract || "（なし）"}`;

  const model = await pickModel(apiKey);

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: 4096,
          // Flash 系は思考モデル。思考を無効化しないと maxOutputTokens を
          // 思考トークンで使い切り，解説本文が空で返ってくることがある。
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    }
  );

  if (!res.ok) {
    console.error("Gemini API error:", res.status, model, await res.text());
    // キャッシュしたモデルが使えなくなっていた場合は次回選び直す。
    cachedModel = null;
    throw new Error(geminiErrorMessage(res.status));
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts
    ?.filter(p => p.text && !p.thought)
    ?.map(p => p.text)
    ?.join("") || null;
  if (!text) throw new Error("解説が空で返ってきました");
  return text;
}

/**
 * Format payload for Discord webhook.
 */
function formatDiscord(metadata, summary) {
  const authorStr = metadata.authors?.length
    ? metadata.authors.slice(0, 5).join(", ") +
      (metadata.authors.length > 5 ? ` 他${metadata.authors.length - 5}名` : "")
    : "不明";

  const fields = [
    { name: "著者", value: authorStr, inline: false },
  ];
  if (metadata.journal) {
    fields.push({
      name: "ジャーナル",
      value: `${metadata.journal}${metadata.year ? ` (${metadata.year})` : ""}`,
      inline: true,
    });
  }
  if (metadata.doi) {
    fields.push({
      name: "DOI",
      value: `https://doi.org/${metadata.doi}`,
      inline: true,
    });
  }

  const embed = {
    title: metadata.title || "（タイトル取得失敗）",
    url: metadata.url,
    color: 0x4a90d9,
    fields,
  };

  if (summary) {
    const hasFullText = metadata.fulltext && metadata.fulltext.length > 500;
    const label = hasFullText ? "解説（全文ベース）" : "解説（アブストラクトベース）";
    embed.description = `📝 **${label}**\n${summary}`;
  } else if (metadata.abstract) {
    const trimmed =
      metadata.abstract.length > 300
        ? metadata.abstract.slice(0, 300) + "…"
        : metadata.abstract;
    embed.description = trimmed;
  }

  embed.footer = { text: "Paper to Chat" };
  embed.timestamp = new Date().toISOString();

  return { embeds: [embed] };
}

/**
 * Escape HTML special characters.
 */
function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Format payload for Teams via Power Automate (HTML message).
 */
function formatTeams(metadata, summary) {
  const authorStr = metadata.authors?.length
    ? metadata.authors.slice(0, 5).join(", ") +
      (metadata.authors.length > 5 ? ` 他${metadata.authors.length - 5}名` : "")
    : "不明";

  const safeTitle = escapeHtml(metadata.title || "（タイトル取得失敗）");
  const safeAuthors = escapeHtml(authorStr);
  const safeDoi = metadata.doi ? escapeHtml(metadata.doi) : null;

  let html = `<b>📄 ${safeTitle}</b><br>`;
  html += `👤 ${safeAuthors}<br>`;

  if (metadata.journal) {
    html += `📖 ${escapeHtml(metadata.journal)}${metadata.year ? ` (${metadata.year})` : ""}<br>`;
  }
  if (safeDoi) {
    html += `🔗 <a href="https://doi.org/${safeDoi}">https://doi.org/${safeDoi}</a><br>`;
  }

  if (summary) {
    const hasFullText = metadata.fulltext && metadata.fulltext.length > 500;
    const label = hasFullText ? "解説（全文ベース）" : "解説（アブストラクトベース）";
    const safeSummary = escapeHtml(summary).replace(/\n/g, "<br>");
    html += `<br>📝 <b>${label}</b><br>${safeSummary}`;
  } else if (metadata.abstract) {
    const trimmed =
      metadata.abstract.length > 300
        ? metadata.abstract.slice(0, 300) + "…"
        : metadata.abstract;
    html += `<br>${escapeHtml(trimmed)}`;
  }

  return { message: html };
}

/**
 * Post to webhook.
 */
async function postToWebhook(webhookUrl, payload) {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Webhook error ${res.status}: ${text}`);
  }
  return true;
}

/**
 * Detect platform from webhook URL.
 */
function detectPlatform(url) {
  if (url.includes("discord.com") || url.includes("discordapp.com")) return "discord";
  return "teams"; // default to Teams for all other webhooks including Power Automate
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "POST_PAPER") {
    (async () => {
      try {
        const { metadata, webhookUrl, claudeApiKey: apiKey } = msg;
        const platform = detectPlatform(webhookUrl);

        // Generate summary if API key is provided. A summary failure must
        // not block posting — fall back to the abstract but report why so
        // the user isn't left guessing.
        let summary = null;
        let summaryError = null;
        if (apiKey) {
          try {
            summary = await generateSummary(metadata, apiKey);
          } catch (e) {
            summaryError = e.message;
          }
        }

        // Format and post
        const payload =
          platform === "teams"
            ? formatTeams(metadata, summary)
            : formatDiscord(metadata, summary);

        await postToWebhook(webhookUrl, payload);
        sendResponse({ success: true, summaryError });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // async
  }
});
