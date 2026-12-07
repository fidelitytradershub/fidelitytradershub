import test from "node:test";
import assert from "node:assert/strict";
import { buildHumanHandoffReply } from "../lib/fth-ai-reply-rules.mjs";

const cases = [
  ["I have paid already, here is my receipt", "payment verification"],
  ["Please refund my order", "refund"],
  ["I cannot log in to my account", "account access"],
  ["My subscription has expired, I need renewal", "renewal"],
  ["I want to upgrade my plan", "plan-change"],
  ["Let me speak to a human agent", "team member"],
  ["I am very disappointed with this service", "complaint"],
  ["What are the daily drawdown and consistency rules?", "firm-specific trading rules"],
  ["I sent a voice note explaining the problem", "voice message"],
];
for (const [message, expected] of cases) {
  test(`handoff: ${message}`, () => {
    const reply = buildHumanHandoffReply(message);
    assert.ok(reply, "Expected a staff handoff reply");
    assert.match(reply.toLowerCase(), /fth team/);
    assert.match(reply.toLowerCase(), /refer/);
    assert.ok(!/payment (has been )?verified|order confirmed|access activated/i.test(reply));
  });
}
test("ordinary product enquiry is not automatically escalated", () => {
  assert.equal(buildHumanHandoffReply("I want a $10,000 prop firm account"), null);
});
