import type { ContentPreference } from "../Interfaces/ContentPreference";

export const DEFAULT_CONTENT_PREFERENCE: ContentPreference = {
  notOffered: [],
  disabled: [],
  coreOfferAnswered: false,
  acceptedTerms: {},
  soundGeneration: false,
  studioSetup: { answered: false, pending: [], acceptedTerms: false },
};
