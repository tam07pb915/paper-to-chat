// popup.js — UI logic for Paper to Chat

const $ = (id) => document.getElementById(id);

let currentMetadata = null;

// ── View switching ──
function showView(view) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $(view).classList.add("active");
}

$("toggleSettings").addEventListener("click", () => {
  loadSettings();
  showView("settingsView");
});
$("cancelSettings").addEventListener("click", () => showView("mainView"));

// ── Settings ──
$("useClaude").addEventListener("change", () => {
  $("apiKeyField").style.display = $("useClaude").checked ? "block" : "none";
});

function loadSettings() {
  chrome.storage.local.get(["webhookUrl", "claudeApiKey", "useClaude"], (data) => {
    $("webhookUrl").value = data.webhookUrl || "";
    $("claudeApiKey").value = data.claudeApiKey || "";
    $("useClaude").checked = !!data.useClaude;
    $("apiKeyField").style.display = data.useClaude ? "block" : "none";
  });
}

$("saveSettings").addEventListener("click", () => {
  const settings = {
    webhookUrl: $("webhookUrl").value.trim(),
    claudeApiKey: $("useClaude").checked ? $("claudeApiKey").value.trim() : "",
    useClaude: $("useClaude").checked,
  };
  chrome.storage.local.set(settings, () => {
    showView("mainView");
  });
});

// ── Extract metadata on popup open ──
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    showNoPaper();
    return;
  }

  try {
    chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_METADATA" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        showNoPaper();
        return;
      }
      if (!response.title || response.title === document.title) {
        // Weak signal — might not be a paper page, but show anyway
      }
      currentMetadata = response;
      renderPaper(response);
    });
  } catch {
    showNoPaper();
  }
}

function renderPaper(meta) {
  $("paperFound").style.display = "block";
  $("noPaper").style.display = "none";

  $("paperTitle").textContent = meta.title || "（タイトル不明）";
  $("paperAuthors").textContent = meta.authors?.length
    ? meta.authors.slice(0, 4).join(", ") +
      (meta.authors.length > 4 ? ` 他${meta.authors.length - 4}名` : "")
    : "—";
  $("paperJournal").textContent =
    (meta.journal || "—") + (meta.year ? ` (${meta.year})` : "");
  $("paperDOI").textContent = meta.doi || "—";

  $("paperAbstract").textContent = meta.abstract
    ? meta.abstract.length > 500
      ? meta.abstract.slice(0, 500) + "…"
      : meta.abstract
    : "（アブストラクト取得失敗）";

  // Show full text availability indicator
  const ftEl = $("fulltextStatus");
  if (ftEl) {
    if (meta.fulltext && meta.fulltext.length > 500) {
      ftEl.textContent = "✅ 全文取得済み（解説が詳細になります）";
      ftEl.style.color = "var(--success)";
    } else {
      ftEl.textContent = "📋 アブストラクトのみ";
      ftEl.style.color = "var(--text-muted)";
    }
    ftEl.style.display = "block";
  }
}

function showNoPaper() {
  $("paperFound").style.display = "none";
  $("noPaper").style.display = "block";
}

// ── Share ──
$("shareBtn").addEventListener("click", async () => {
  if (!currentMetadata) return;

  const data = await chrome.storage.local.get(["webhookUrl", "claudeApiKey", "useClaude"]);
  if (!data.webhookUrl) {
    setStatus("⚙ Webhook URLを設定してください", "error");
    setTimeout(() => {
      loadSettings();
      showView("settingsView");
    }, 800);
    return;
  }

  const btn = $("shareBtn");
  btn.disabled = true;
  btn.textContent = data.useClaude ? "⏳ 解説を生成中…" : "⏳ 投稿中…";
  setStatus("", "");

  chrome.runtime.sendMessage(
    {
      type: "POST_PAPER",
      metadata: currentMetadata,
      webhookUrl: data.webhookUrl,
      claudeApiKey: data.useClaude ? data.claudeApiKey : null,
    },
    (response) => {
      btn.disabled = false;
      btn.textContent = "💬 投稿する";

      if (response?.success) {
        if (response.summaryError) {
          setStatus(`⚠ 投稿しました（解説の生成に失敗：${response.summaryError}）`, "warn");
        } else {
          setStatus("✅ 投稿しました！", "success");
        }
      } else {
        setStatus(`❌ ${response?.error || "投稿に失敗しました"}`, "error");
      }
    }
  );
});

function setStatus(msg, type) {
  const el = $("statusMsg");
  el.textContent = msg;
  el.className = `status-msg ${type}`;
}

// Go
init();
