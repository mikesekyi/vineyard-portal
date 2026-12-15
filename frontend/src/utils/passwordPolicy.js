export const PASSWORD_RULES = [
  {
    key: "length",
    label: "At least 8 characters",
    test: (pw) => String(pw || "").length >= 8,
  },
  {
    key: "upper",
    label: "At least 1 uppercase letter (A–Z)",
    test: (pw) => /[A-Z]/.test(String(pw || "")),
  },
  {
    key: "lower",
    label: "At least 1 lowercase letter (a–z)",
    test: (pw) => /[a-z]/.test(String(pw || "")),
  },
  {
    key: "number",
    label: "At least 1 number (0–9)",
    test: (pw) => /\d/.test(String(pw || "")),
  },
  {
    key: "special",
    label: "At least 1 special character (!@#$%^&*...)",
    test: (pw) => /[^A-Za-z0-9]/.test(String(pw || "")),
  },
];

const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "admin123",
  "12345678",
  "123456789",
  "qwerty123",
  "vineyard123",
  "faithledger123",
]);

export function evaluatePasswordPolicy(password, hints = []) {
  const pw = String(password || "");
  const ruleResults = PASSWORD_RULES.map((rule) => ({
    key: rule.key,
    label: rule.label,
    passed: rule.test(pw),
  }));

  const lowerPw = pw.toLowerCase();
  const isCommon = COMMON_WEAK_PASSWORDS.has(lowerPw);
  const matchesHint = (Array.isArray(hints) ? hints : [])
    .map((h) => String(h || "").trim().toLowerCase())
    .filter((h) => h.length >= 3)
    .some((h) => lowerPw.includes(h));

  const passedCount = ruleResults.filter((r) => r.passed).length;
  const allRulesPassed = ruleResults.every((r) => r.passed);
  const valid = allRulesPassed && !isCommon && !matchesHint;

  let strengthLabel = "Weak";
  if (valid && passedCount === PASSWORD_RULES.length && pw.length >= 12) {
    strengthLabel = "Strong";
  } else if (valid) {
    strengthLabel = "Good";
  } else if (passedCount >= 3) {
    strengthLabel = "Fair";
  }

  let message = "";
  if (isCommon) {
    message = "Choose a less common password.";
  } else if (matchesHint) {
    message = "Password should not contain your name, email, or phone.";
  } else if (!allRulesPassed) {
    message = "Password must meet all strong password requirements.";
  }

  return {
    valid,
    passedCount,
    totalRules: PASSWORD_RULES.length,
    strengthLabel,
    rules: ruleResults,
    message,
  };
}