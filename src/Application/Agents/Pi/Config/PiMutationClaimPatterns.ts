const CLAIM_VERBS =
  "added|made|created|wrote|written|composed|arranged|produced|programmed|sequenced|built|set|changed|moved|edited|fixed|updated|rendered|generated|increased|decreased|lowered|raised|turned|applied|replaced|removed|deleted|renamed|adjusted|tweaked|swapped";

export const PI_COMPLETION_CLAIM_PATTERN = new RegExp(
  `(?:\\bi(?:'ve| have)?(?:\\s+(?:now|just|also|already|successfully))?\\s+(?:${CLAIM_VERBS})\\b)`
    + `|(?:\\b(?:has|have|had)\\s+been\\s+(?:${CLAIM_VERBS})\\b)`
    + `|(?:\\b(?:done|finished|all set)\\b)`,
  "iu",
);
