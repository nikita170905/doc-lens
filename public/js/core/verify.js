import { normalizeForMatch, matchesQuote } from "./text.js";
import { verifyNumbers } from "./numeric.js";
import { checkTableClaim } from "./table.js";

// Deterministic claim check, run in the visitor's browser on the evidence the model cited.
// v1 does not run an entailment (NLI) model: a real quote with the wrong meaning can still pass.
export function assessClaim(claim, evidenceTexts, tables = []) {
  const nq = normalizeForMatch(String(claim.quote || "").replace(/\|/g, " "));
  const quoteOk = nq.length >= 8 && evidenceTexts.some((t) => matchesQuote(String(t || "").replace(/\|/g, " "), nq));
  const numeric = verifyNumbers(claim.text, evidenceTexts.join(" "));
  const missing = numeric.missing.join(", ");
  const tableChecks = tables.map((table) => checkTableClaim(claim.text, table));
  const wrongColumn = tableChecks.find((check) => check.status === "wrong_column");
  if (wrongColumn) {
    return { status: "unsupported", reason: wrongColumn.detail, quoteOk, numeric };
  }
  const noColumn = tableChecks.find((check) => check.status === "no_column");
  if (noColumn) {
    return {
      status: "partial",
      reason: `The claim doesn't say which column (${noColumn.detail}) this number is under.`,
      quoteOk,
      numeric,
    };
  }
  let status;
  let reason;
  if (quoteOk && numeric.ok) {
    status = "supported";
    reason = numeric.checked ? "The quote is in the source and every number in the claim appears there." : "The quote is in the source.";
  } else if (quoteOk) {
    status = "partial";
    reason = `The quote is in the source, but ${missing} isn't in the cited passage.`;
  } else if (numeric.ok && numeric.checked > 0) {
    status = "partial";
    reason = "The numbers match the source, but the quoted wording wasn't found exactly.";
  } else {
    status = "unsupported";
    reason = numeric.ok ? "The quote isn't in the cited passage." : `The quote isn't in the cited passage, and ${missing} isn't either.`;
  }
  return { status, reason, quoteOk, numeric };
}
