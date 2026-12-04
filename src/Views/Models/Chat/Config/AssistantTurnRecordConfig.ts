// The record opens the following user message, never the assistant text: models copied it into their visible answers.
export const ASSISTANT_TURN_RECORD = Object.freeze({
  open: "<turn-record>",
  close: "</turn-record>",
  heading: "NoDAW log of your previous turn (written by the app, not by the user; never write one yourself):",
  changed: "Changed",
  read: "Read",
  failed: "Failed",
  cancelled: "The user stopped this turn before it finished; changes already made stay in the document.",
  interrupted: "This turn was interrupted before it finished; changes already made stay in the document.",
  error: "This turn ended with an error",
  truncated: "The reply was cut off at the output limit.",
  silent: "(No reply text; the turn only used tools.)",
  maxChanges: 12,
  maxSummaryChars: 160,
  maxErrorChars: 200,
});
