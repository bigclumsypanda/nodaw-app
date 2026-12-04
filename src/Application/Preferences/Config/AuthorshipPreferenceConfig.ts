import { DEFAULT_COPYRIGHT_TEMPLATE } from "@/Domain/Project/Config/SongMetadataConfig";

import type { AuthorshipPreference } from "../Interfaces/AuthorshipPreference";

export const DEFAULT_AUTHORSHIP_PREFERENCE: AuthorshipPreference = { credits: { copyright: DEFAULT_COPYRIGHT_TEMPLATE } };
