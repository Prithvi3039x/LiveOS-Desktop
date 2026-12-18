const VALID_CATEGORIES = [
  "development",
  "education",
  "research",
  "entertainment",
  "productivity",
  "communication",
  "other",
];

// Ambiguous domains like youtube.com, reddit.com, x.com are intentionally omitted
// from DOMAIN_RULES so Cache, Chrome Gemini Nano, or Gemini Flash can disambiguate.
const DOMAIN_RULES = [
  {
    pattern:
      /^(github\.com|gitlab\.com|stackoverflow\.com|npmjs\.com|developer\.mozilla\.org|localhost|127\.0\.0\.1)$/i,
    category: "development",
    rationale: "Developer code/docs domain",
  },
  {
    pattern: /^(ai\.google\.dev|aistudio\.google\.com|cloud\.google\.com|firebase\.google\.com)$/i,
    category: "development",
    rationale: "Google developer console/docs",
  },
  {
    pattern: /^(coursera\.org|udemy\.com|edx\.org|khanacademy\.org|leetcode\.com)$/i,
    category: "education",
    rationale: "Structured learning platform",
  },
  {
    pattern:
      /^(arxiv\.org|scholar\.google\.com|ieeexplore\.ieee\.org|semanticscholar\.org|wikipedia\.org)$/i,
    category: "research",
    rationale: "Academic / reference research domain",
  },
  {
    pattern:
      /^(calendar\.google\.com|docs\.google\.com|sheets\.google\.com|slides\.google\.com|drive\.google\.com|notion\.so|linear\.app|trello\.com|figma\.com)$/i,
    category: "productivity",
    rationale: "Workspace / planning domain",
  },
  {
    pattern:
      /^(mail\.google\.com|meet\.google\.com|chat\.google\.com|slack\.com|discord\.com|teams\.microsoft\.com|zoom\.us|web\.whatsapp\.com)$/i,
    category: "communication",
    rationale: "Messaging / video call domain",
  },
  {
    pattern: /^(netflix\.com|twitch\.tv|open\.spotify\.com|primevideo\.com|hotstar\.com)$/i,
    category: "entertainment",
    rationale: "Media streaming domain",
  },
];

const APP_RULES = [
  {
    pattern:
      /\b(visual studio code|code|cursor|windsurf|antigravity|webstorm|pycharm|intellij|android studio|windows terminal|powershell|cmd|wt|gitkraken|postman|mysql|dbeaver|pgadmin|docker)\b/i,
    category: "development",
    rationale: "Developer IDE, DB, or terminal tool",
  },
  {
    pattern:
      /\b(notion|obsidian|microsoft word|word|excel|powerpoint|figma|todoist|notepad|onenote|libreoffice)\b/i,
    category: "productivity",
    rationale: "Notes, design, document, or planning app",
  },
  {
    pattern: /\b(slack|discord|microsoft teams|zoom|whatsapp|telegram|outlook|thunderbird)\b/i,
    category: "communication",
    rationale: "Communication client",
  },
  {
    pattern: /\b(spotify|netflix|vlc|steam|epic games)\b/i,
    category: "entertainment",
    rationale: "Media or gaming app",
  },
];

const TITLE_EDUCATION_PATTERN =
  /\b(lecture|tutorial|course|lesson|algorithm|data structures|leetcode|documentation|api docs|system design|programming|typescript|javascript|python|react|rust|golang|docker|kubernetes|stanford|mit ocw|cs50|crash course|roadmap|explained|how to build)\b/i;

const TITLE_RESEARCH_PATTERN =
  /\b(arxiv|paper|research|benchmark|whitepaper|abstract|thesis|survey|study|rfc \d+)\b/i;

const TITLE_ENTERTAINMENT_PATTERN =
  /(#shorts\b|\byoutube shorts\b|\binstagram reels\b|\bfacebook watch\b|\bofficial trailer\b|\bmusic video\b|\bgameplay\b|\bvlog\b|\bhighlights\b|\bstandup\b|\bcomedy\b|\bmeme\b|\blivestream\b|\bepisode \d+\b)/i;

function classifyByRules({ app = "", title = "", domain = "" } = {}) {
  const cleanDomain = String(domain || "")
    .trim()
    .toLowerCase();
  if (cleanDomain) {
    for (const rule of DOMAIN_RULES) {
      if (rule.pattern.test(cleanDomain)) {
        return {
          category: rule.category,
          confidence: 0.95,
          rationale: rule.rationale,
          source: "rule",
        };
      }
    }
  }

  // Leave ambiguous browser domains (e.g. youtube.com, reddit.com) for Cache,
  // Chrome Gemini Nano, title heuristics, or Gemini Flash disambiguation.
  const isBrowser = /\b(chrome|brave|edge|msedge|firefox|arc|opera)\b/i.test(app);
  if (isBrowser) {
    return null;
  }

  const combinedApp = `${app} ${title}`;
  for (const rule of APP_RULES) {
    if (rule.pattern.test(combinedApp)) {
      return {
        category: rule.category,
        confidence: 0.9,
        rationale: rule.rationale,
        source: "rule",
      };
    }
  }

  return null;
}

// Local offline fallback when Strict Local Mode is active or Cloud Gemini is unavailable.
function classifyByTitleHeuristics({ title = "", domain = "" } = {}) {
  const text = `${domain} ${title}`.trim();
  if (!text) return null;

  if (TITLE_ENTERTAINMENT_PATTERN.test(text)) {
    return {
      category: "entertainment",
      confidence: 0.78,
      rationale: "Matched entertainment title keywords locally",
      source: "local:heuristic",
    };
  }

  if (TITLE_RESEARCH_PATTERN.test(text)) {
    return {
      category: "research",
      confidence: 0.8,
      rationale: "Matched research/paper keywords locally",
      source: "local:heuristic",
    };
  }

  if (TITLE_EDUCATION_PATTERN.test(text)) {
    return {
      category: "education",
      confidence: 0.8,
      rationale: "Matched technical/learning keywords locally",
      source: "local:heuristic",
    };
  }

  return null;
}

module.exports = {
  VALID_CATEGORIES,
  classifyByRules,
  classifyByTitleHeuristics,
};
