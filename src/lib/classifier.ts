// Mind Vault — local sensitive-data detector + local type fallback.
//
// CRITICAL: this runs BEFORE any LLM call. It gates whether raw content is
// allowed to be sent to the LLM at all. When in doubt, mark sensitive.

import type { Detection, PublicType, SensitiveType } from "@/lib/types";

interface RuleHit {
  type: SensitiveType;
  score: number;
  reason: string;
  isValue: boolean;
}

const TOKEN_PREFIX_PATTERNS: Array<{
  re: RegExp;
  type: SensitiveType;
  label: string;
}> = [
  { re: /\bsk_live_[A-Za-z0-9_]+/, type: "api_key", label: "stripe live key" },
  { re: /\bpk_live_[A-Za-z0-9_]+/, type: "api_key", label: "stripe live key" },
  { re: /\bsk_test_[A-Za-z0-9_]+/, type: "api_key", label: "stripe test key" },
  { re: /\bpk_test_[A-Za-z0-9_]+/, type: "api_key", label: "stripe test key" },
  { re: /\bghp_[A-Za-z0-9]{16,}/, type: "api_key", label: "github PAT" },
  { re: /\bgho_[A-Za-z0-9]{16,}/, type: "api_key", label: "github oauth token" },
  { re: /\bghu_[A-Za-z0-9]{16,}/, type: "api_key", label: "github user token" },
  { re: /\bghs_[A-Za-z0-9]{16,}/, type: "api_key", label: "github server token" },
  { re: /\bgithub_pat_[A-Za-z0-9_]+/, type: "api_key", label: "github PAT" },
  { re: /\bAKIA[0-9A-Z]{12,}/, type: "api_key", label: "AWS access key" },
  { re: /\bAIza[0-9A-Za-z\-_]{20,}/, type: "api_key", label: "google API key" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]+/, type: "token", label: "slack token" },
  { re: /\bglpat-[A-Za-z0-9_-]+/, type: "api_key", label: "gitlab PAT" },
  { re: /\bghr_[A-Za-z0-9]{16,}/, type: "api_key", label: "github refresh token" },
  { re: /\brk_live_[A-Za-z0-9_]+/, type: "api_key", label: "stripe restricted key" },
  { re: /\bwhsec_[A-Za-z0-9+/=]{16,}/, type: "api_key", label: "webhook secret" },
  // OpenAI / Anthropic / OpenRouter. A digit is required so that kebab-case
  // names such as "sk-some-long-package-name" do not match.
  { re: /\bsk-(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{20,}/, type: "api_key", label: "AI provider key" },
  { re: /\bASIA[0-9A-Z]{12,}/, type: "api_key", label: "AWS temporary key" },
  { re: /\bnpm_[A-Za-z0-9]{30,}/, type: "token", label: "npm token" },
  { re: /\bhf_[A-Za-z0-9]{20,}/, type: "token", label: "hugging face token" },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}/, type: "token", label: "JWT" },
];

// `\b` and `\w` only know ASCII letters, so Cyrillic words need explicit
// \p{L} boundaries.
const PIN_RE = /(?<![\p{L}\d])(?:pin|пін|cvv|cvc)(?!\p{L})[^\d\n]{0,15}\d{3,8}(?!\d)/iu;
const LOGIN_PAIR_RE =
  /(?<!\p{L})(?:login|username|логін\p{L}*)\s*[:=]?\s*\S+[\s,;/|]+(?=\S*\d)(?=\S*\p{L})\S{6,}/iu;
const PASSWORD_VALUE_RE =
  /(?<![\p{L}\d])(?:pass|pw|psw|passphrase|password|passwd|pwd|парол\p{L}*)\s*[:=]\s*\S{4,}/iu;
const FILE_NAME_RE =
  /^[\w./-]+\.(?:md|txt|json|ya?ml|toml|xml|html?|css|[jt]sx?|php|py|sh|sql|csv|pdf|docx?|xlsx?|png|jpe?g|svg|zip|log)$/i;

const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;

/**
 * Detect whether `raw` (optionally combined with `note`) contains sensitive
 * data. Returns a score, the best-guess sensitive type, and a human-readable
 * reason. Conservative: isSensitive = score >= 5, but we still record reasons
 * for borderline cases (score >= 1).
 */
export function detectSensitive(
  raw: string,
  note?: string | null
): Detection {
  const text = `${raw ?? ""}\n${note ?? ""}`;
  const lower = text.toLowerCase();
  const hits: RuleHit[] = [];

  // `add` records a found secret value, `addKeyword` only a word about secrets.
  const add = (type: SensitiveType, score: number, reason: string) =>
    hits.push({ type, score, reason, isValue: true });
  const addKeyword = (type: SensitiveType, score: number, reason: string) =>
    hits.push({ type, score, reason, isValue: false });

  // password / пароль / passwd / pwd
  if (/(password|парол|passwd|passphrase|pwd)/i.test(lower)) {
    addKeyword("password", 6, "contains password keyword");
  }
  // api key / apikey
  if (/api[_\s-]?(?:key|ключ)|ключ\p{L}*\s+(?:до\s+|від\s+)?api/iu.test(lower)) {
    addKeyword("api_key", 6, "contains api_key keyword");
  }
  // client secret
  if (/client[_\s]?secret/i.test(lower)) {
    addKeyword("api_key", 6, "contains client_secret keyword");
  }
  // generic secret / секрет
  if (/(secret|секрет)/i.test(lower)) {
    addKeyword("secret", 4, "contains secret keyword");
  }
  // bare token word
  if (/\btoken\b|(?<!\p{L})токен/iu.test(lower)) {
    addKeyword("token", 4, "contains token keyword");
  }
  // bearer
  if (/\bbearer\b/i.test(lower)) {
    addKeyword("token", 4, "contains bearer keyword");
  }
  // private key (word form, EN + RU/UK)
  if (/private[_\s]?key|(?:приватн|закрит|секретн)\p{L}*\s+ключ/iu.test(lower)) {
    addKeyword("private_key", 8, "contains private_key keyword");
  }
  // PEM private key block
  if (PRIVATE_KEY_BLOCK_RE.test(text)) {
    add("private_key", 8, "contains PEM private key block");
  }
  // credentials / облікові дані
  if (/credentials|обліков\p{L}*\s+дан/iu.test(lower)) {
    addKeyword("credential", 4, "contains credentials keyword");
  }
  // mnemonic / seed phrase
  if (/mnemonic|seed\s*phrase|сид[-\s]?фраза/i.test(lower)) {
    addKeyword("secret", 8, "contains mnemonic/seed phrase keyword");
  }

  // Known token prefixes at line start (or anywhere — but prefixes are
  // distinctive enough that we accept them inline).
  for (const { re, type, label } of TOKEN_PREFIX_PATTERNS) {
    if (re.test(text)) {
      add(type, 8, `contains known token prefix (${label})`);
    }
  }

  // "pass: x" / "пароль = x"
  if (PASSWORD_VALUE_RE.test(text)) {
    add("password", 6, "password assignment");
  }
  // PIN / CVV followed by digits
  if (PIN_RE.test(text)) {
    add("secret", 6, "PIN or CVV code");
  }
  // "login admin qwerty12"
  if (LOGIN_PAIR_RE.test(text)) {
    add("credential", 6, "looks like login and password");
  }

  // email:password-ish. After plain whitespace the next word must mix letters
  // and digits, otherwise "write to bob@example.com tomorrow" would match.
  if (
    /[\w.+-]+@[\w-]+\.[\w.-]*\w(?:\s*[:;|/]\s*\S{4,}|\s+(?=\S*\d)(?=\S*[A-Za-z])\S{6,})/.test(text)
  ) {
    add("credential", 6, "looks like email:password pair");
  }
  // URL with embedded creds
  if (/[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s:@/]+@[^\s/]+/i.test(text)) {
    add("credential", 6, "URL with embedded credentials");
  }

  // key=value style secret assignment
  // (run the global regex manually so we can attribute the type by key)
  {
    const kvRe = new RegExp(
      /(?:api[_\s-]?key|password|passwd|pwd|secret|token|access[_\s]?key)\s*[:=]\s*([^\s]{8,})/.source,
      "gi"
    );
    let m: RegExpExecArray | null;
    while ((m = kvRe.exec(text)) !== null) {
      const key = m[0].split(/[:=]/)[0].toLowerCase();
      let t: SensitiveType = "secret";
      if (/password|passwd|pwd/.test(key)) t = "password";
      else if (/api[_\s-]?key|access[_\s]?key/.test(key)) t = "api_key";
      else if (/token/.test(key)) t = "token";
      else if (/secret/.test(key)) t = "secret";
      add(t, 6, `key=value assignment (${key})`);
      if (m.index === kvRe.lastIndex) kvRe.lastIndex++; // avoid zero-width loop
    }
  }

  // Bare password/token heuristic. A user may paste only the secret value,
  // without a label such as "password:". Restrict this to a single token so
  // ordinary prose and shell commands are not classified as secrets.
  const trimmedRaw = (raw ?? "").trim();
  const isSingleToken = trimmedRaw.length > 0 && !/\s/.test(trimmedRaw);
  if (
    isSingleToken &&
    !/^https?:\/\//i.test(trimmedRaw) &&
    !/^[/~.]/.test(trimmedRaw) &&
    !FILE_NAME_RE.test(trimmedRaw)
  ) {
    const classes = [
      /[a-z]/.test(trimmedRaw),
      /[A-Z]/.test(trimmedRaw),
      /[0-9]/.test(trimmedRaw),
      /[^A-Za-z0-9]/.test(trimmedRaw),
    ].filter(Boolean).length;

    if (trimmedRaw.length >= 8 && classes >= 3) {
      add("password", 6, "looks like a bare high-entropy password");
    } else if (
      trimmedRaw.length >= 24 &&
      /^[A-Za-z0-9+/=_-]+$/.test(trimmedRaw)
    ) {
      add("token", 6, "looks like a bare opaque token");
    }
  }

  // Pure hex string (whole trimmed raw)
  if (/^[a-f0-9]{32,}$/i.test(trimmedRaw)) {
    add("token", 6, "looks like a pure hex secret");
  }

  // Long opaque tokens boost: if score already >= 2, add up to +4 total.
  const preliminaryScore = hits.reduce((a, h) => a + h.score, 0);
  if (preliminaryScore >= 2) {
    const tokens = text
      .split(/\s+/)
      .filter((t) => t.length >= 24 && /^[A-Za-z0-9+/=_-]+$/.test(t));
    if (tokens.length > 0) {
      const boost = Math.min(4, tokens.length * 2);
      add("token", boost, `${tokens.length} long opaque token(s) detected`);
    }
  }

  // Aggregate.
  const totalScore = hits.reduce((a, h) => a + h.score, 0);
  const isSensitive = totalScore >= 5;

  // Pick the highest-scoring type. Tie-break by order of appearance
  // (first added wins among ties). Default "secret".
  let bestType: SensitiveType = "secret";
  let bestScore = -1;
  for (const h of hits) {
    if (h.score > bestScore) {
      bestScore = h.score;
      bestType = h.type;
    }
  }

  const reason = hits.length
    ? hits.map((h) => `${h.reason} (+${h.score})`).join("; ")
    : "no sensitive signals";

  return {
    isSensitive,
    type: bestType,
    reason,
    score: totalScore,
    hasSecretValue: isSensitive && hits.some((h) => h.isValue),
  };
}

/**
 * Whether the description of a secret can be shown as the note title. Titles are
 * stored in plaintext and are part of the AI search index, so this is stricter
 * than `hasSecretValue`: "password Qwerty12" has no separator and is not
 * detected as a value, but any longer word with a digit or a special character
 * may be one. A password made only of letters cannot be told from a word.
 */
export function isSafeSecretTitle(description: string): boolean {
  if (detectSensitive(description).hasSecretValue) return false;
  return !description
    .split(/\s+/)
    .some((word) => word.length >= 4 && /[\d!#$%^&*=+~?\\|<>{}[\]]/.test(word));
}

/**
 * Best-effort LOCAL type inference for non-sensitive content, used when the
 * LLM is unavailable (or as a final fallback). Never throws.
 */
export function inferTypeLocally(raw: string): PublicType {
  const text = (raw ?? "").trim();
  if (!text) return "note";
  const lower = text.toLowerCase();

  // link
  if (/^https?:\/\//i.test(text)) return "link";

  // config: JSON / YAML-ish / env (KEY=VALUE)
  if (/^[[{]/.test(text)) return "config";
  if (/^[\w.-]+\s*=\s*.+/m.test(text) && /[\r\n]/.test(text)) return "config";
  if (/^[A-Z_][A-Z0-9_]*\s*=\s*.+/m.test(text)) return "config";

  // instruction: step markers OR "як " / "how to"
  const lines = text.split(/\r?\n/);
  if (lines.length >= 2) {
    if (/(^|\s)\d+\.\s/.test(text) || /крок/i.test(lower) || /\bstep\b/i.test(lower)) {
      return "instruction";
    }
  }
  if (/^(як|how to)\b/i.test(text)) return "instruction";

  // command
  if (/^\$\s/.test(text)) return "command";
  if (lines.length === 1) {
    if (/\s&&\s/.test(text) || /\bsudo\s/.test(lower) || /\bnpm\s/.test(lower) ||
        /\bbun\s/.test(lower) || /\bdocker\s/.test(lower)) {
      return "command";
    }
  }

  // contact: email + phone
  if (/@/.test(text) && /\+?\d{6,}/.test(text)) return "contact";

  // code
  if (/[{}]/.test(text) || /\bfunction\b/.test(lower) || /=>/.test(text) ||
      /\bdef\s/.test(text) || /\bimport\s/.test(lower)) {
    return "code";
  }

  return "note";
}
