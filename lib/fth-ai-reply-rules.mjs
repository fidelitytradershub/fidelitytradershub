export function buildHumanHandoffReply(customerMessage) {
  const message = String(customerMessage || "").toLowerCase();
  const cases = [
    [/\b(refund|chargeback|cancel my order|cancel my subscription)\b/, "refund or cancellation request"],
    [/\b(paid|payment sent|sent the money|transfer done|i have transferred|receipt|proof of payment|payment screenshot|debit(ed)? my account)\b/, "payment verification or payment issue"],
    [/\b(cannot|can't|unable to|not able to).{0,35}\b(login|log in|sign in|access|activate|activation|renew|renewal)\b|\b(access|login|activation).{0,35}\b(problem|issue|not working|failed)\b/, "account access or activation issue"],
    [/\b(renew|renewal|extend my subscription|upgrade|downgrade|change my plan)\b/, "renewal or plan-change request"],
    [/\b(speak to|talk to|contact) (a )?(human|person|agent|staff|admin|team member)\b|\breal person\b/, "request to speak with a team member"],
    [/\b(angry|disappointed|unacceptable|scam|fraud|report you|complaint|complain|lawyer|legal action)\b/, "customer complaint or escalation"],
    [/\b(drawdown|consistency rule|consistency rules|payout rule|payout rules|profit target|trading rules|weekend holding|news trading|minimum trading days)\b/, "firm-specific trading rules that need confirmation"],
    [/\b(voice note|audio message)\b/, "voice message that needs staff review"],
  ];
  const match = cases.find(([pattern]) => pattern.test(message));
  if (!match) return null;
  return \`Thanks for letting us know. I'll refer this \${match[1]} to the FTH team so they can check the details and guide you. I can't confirm or change anything until the team has reviewed it.\`;
}
