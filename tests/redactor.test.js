const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isSensitiveActivity,
  redactActivity,
  buildActivitySignature,
  cleanText,
} = require("../ai/redactor");

test("isSensitiveActivity blocks password managers, banking, secrets, and incognito", () => {
  assert.strictEqual(isSensitiveActivity({ app: "Chrome", title: "Docs", incognito: true }), true);
  assert.strictEqual(isSensitiveActivity({ app: "1Password", title: "Work" }), true);
  assert.strictEqual(isSensitiveActivity({ app: "Bitwarden", title: "Items" }), true);
  assert.strictEqual(
    isSensitiveActivity({ app: "Chrome", domain: "chase.com", title: "Checking" }),
    true
  );
  assert.strictEqual(
    isSensitiveActivity({ app: "Visual Studio Code", title: "App.tsx", domain: "" }),
    false
  );
});

test("redactActivity and cleanText strip paths, emails, query strings, and API tokens", () => {
  const { redacted, withheldFields } = redactActivity({
    app: "Visual Studio Code",
    domain: "https://www.github.com/Prithvi3039x/LiveOS?token=secret",
    title:
      "C:\\Users\\prithvi\\repo\\key.js /home/user/.env dev@example.com https://api.dev/v1?k=9 AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345",
  });

  assert.strictEqual(redacted.domain, "github.com");
  assert.ok(!redacted.title.includes("prithvi"));
  assert.ok(!redacted.title.includes("/home/user"));
  assert.ok(!redacted.title.includes("dev@example.com"));
  assert.ok(!redacted.title.includes("?k=9"));
  assert.ok(!redacted.title.includes("AIzaSy"));
  assert.ok(redacted.title.includes("[PATH]"));
  assert.ok(redacted.title.includes("[EMAIL]"));
  assert.ok(redacted.title.includes("[SECRET]"));

  assert.ok(withheldFields.includes("local file paths"));
  assert.ok(withheldFields.includes("email addresses"));
  assert.ok(withheldFields.includes("full URLs and query parameters"));
  assert.ok(withheldFields.includes("credentials/tokens"));

  const plain = cleanText("Normal title without secrets");
  assert.strictEqual(plain.cleaned, "Normal title without secrets");
  assert.deepStrictEqual(plain.withheld, []);

  // Credential-bearing URL strips username before email regex
  const credUrl = cleanText("Opened https://alice:secret123@intranet.local/docs?q=1");
  assert.ok(!credUrl.cleaned.includes("alice"));
  assert.ok(!credUrl.cleaned.includes("secret123"));
  assert.ok(credUrl.cleaned.includes("intranet.local"));
});

test("buildActivitySignature normalizes unread counters and timestamps consistently", () => {
  const s1 = buildActivitySignature({ app: "Slack", title: "(3) #hackathon" });
  const s2 = buildActivitySignature({ app: "Slack", title: "(19) #hackathon" });
  assert.strictEqual(s1.hash, s2.hash);
  assert.strictEqual(s1.pattern, "#hackathon");
});
