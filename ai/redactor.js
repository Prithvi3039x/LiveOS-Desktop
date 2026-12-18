const crypto = require("crypto");

const SENSITIVE_APP_PATTERNS = [
  /1password/i,
  /bitwarden/i,
  /keepass/i,
  /lastpass/i,
  /dashlane/i,
  /authenticator/i,
];

const SENSITIVE_DOMAIN_OR_TITLE_PATTERNS = [
  /\bincognito\b/i,
  /\binprivate\b/i,
  /\bprivate browsing\b/i,
  /\bbank(ing)?\b/i,
  /\bnetbanking\b/i,
  /\bchase\.com\b/i,
  /\bpaypal\.com\b/i,
  /\bstripe\.com\b/i,
  /\bpassword\b/i,
  /\bpasskey\b/i,
  /\bvault\b/i,
  /\bsecret\b/i,
];

function isSensitiveActivity({ app = "", title = "", domain = "", incognito = false } = {}) {
  if (incognito) return true;
  if (SENSITIVE_APP_PATTERNS.some((re) => re.test(app))) return true;
  const combined = `${domain} ${title}`;
  return SENSITIVE_DOMAIN_OR_TITLE_PATTERNS.some((re) => re.test(combined));
}

function cleanText(raw = "") {
  const withheld = new Set();
  let text = String(raw || "").trim();

  // Strip Windows paths (supporting folder names with spaces without spanning into URLs/emails)
  if (/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n@]+\\)*[^\\/:*?"<>|\r\n\s]+/.test(text)) {
    withheld.add("local file paths");
    text = text.replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n@]+\\)*[^\\/:*?"<>|\r\n\s]+/g, "[PATH]");
  }

  // Strip POSIX home/root paths (e.g. /Users/alice/...)
  if (/(^|\s)\/(Users|home|var|etc|tmp|mnt|opt)\/[^\s]+/.test(text)) {
    withheld.add("local file paths");
    text = text.replace(/(^|\s)\/(Users|home|var|etc|tmp|mnt|opt)\/[^\s]+/g, "$1[PATH]");
  }

  // Strip URLs down to hostname BEFORE emails so https://user:pass@host never leaks username
  if (/https?:\/\/[^\s]+/i.test(text)) {
    withheld.add("full URLs and query parameters");
    text = text.replace(/https?:\/\/(?:[^\s/@]+@)?([^/\s?#]+)[^\s]*/gi, "$1");
  }

  // Strip email addresses
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) {
    withheld.add("email addresses");
    text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]");
  }

  // Strip common API key / token shapes
  if (/\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\b/.test(text)) {
    withheld.add("credentials/tokens");
    text = text.replace(
      /\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\b/g,
      "[SECRET]"
    );
  }

  // Normalize whitespace and truncate long window titles
  text = text.replace(/\s+/g, " ").trim().slice(0, 140);

  return {
    cleaned: text,
    withheld: [...withheld],
  };
}

function normalizeTitleForSignature(title = "") {
  return String(title || "")
    .replace(/^\(\d+\+?\)\s*/, "") // Unread counts like "(3) Slack"
    .replace(/^\*\s*/, "") // Unsaved file indicator
    .replace(/\b\d{2,}:\d{2}\b/g, "[TIME]")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, 100);
}

function redactActivity(activity = {}) {
  const app = String(activity.app || "")
    .trim()
    .slice(0, 80);
  const rawDomain = String(activity.domain || "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .split("?")[0]
    .trim()
    .slice(0, 80);

  const { cleaned: cleanedTitle, withheld } = cleanText(activity.title || "");
  const alwaysWithheld = [
    "full URL paths & query strings",
    "page contents & keystrokes",
    "local filesystem paths",
    ...withheld,
  ];

  return {
    redacted: {
      app,
      domain: rawDomain || null,
      title: cleanedTitle || app || "Unknown",
    },
    withheldFields: [...new Set(alwaysWithheld)],
  };
}

function buildActivitySignature(activity = {}) {
  const { redacted } = redactActivity(activity);
  const normalizedPattern = normalizeTitleForSignature(redacted.title);
  const key = `${redacted.app.toLowerCase()}|${redacted.domain || ""}|${normalizedPattern}`;
  const hash = crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);

  return {
    hash,
    app: redacted.app,
    domain: redacted.domain || "",
    pattern: normalizedPattern,
  };
}

module.exports = {
  isSensitiveActivity,
  redactActivity,
  buildActivitySignature,
  cleanText,
};
