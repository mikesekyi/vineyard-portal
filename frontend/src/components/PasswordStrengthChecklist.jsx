import React from "react";
import { evaluatePasswordPolicy } from "../utils/passwordPolicy";

export default function PasswordStrengthChecklist({ password, hints = [] }) {
  if (!password) return null;

  const evalResult = evaluatePasswordPolicy(password, hints);
  const pct = Math.round((evalResult.passedCount / evalResult.totalRules) * 100);

  const barColor =
    evalResult.strengthLabel === "Strong"
      ? "bg-emerald-600"
      : evalResult.strengthLabel === "Good"
      ? "bg-teal-600"
      : evalResult.strengthLabel === "Fair"
      ? "bg-amber-500"
      : "bg-rose-500";

  return (
    <div className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-emerald-900">Password strength</span>
        <span
          className={`font-semibold ${
            evalResult.valid ? "text-emerald-700" : "text-amber-800"
          }`}
        >
          {evalResult.strengthLabel} ({evalResult.passedCount}/{evalResult.totalRules})
        </span>
      </div>

      <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="space-y-1">
        {evalResult.rules.map((rule) => (
          <li
            key={rule.key}
            className={`flex items-center gap-1.5 ${
              rule.passed ? "text-emerald-800" : "text-emerald-950/65"
            }`}
          >
            <span className="font-bold">{rule.passed ? "✓" : "•"}</span>
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}