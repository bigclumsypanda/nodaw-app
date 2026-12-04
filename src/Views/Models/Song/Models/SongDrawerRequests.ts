import type { SongDrawerTab } from "@/Application/Preferences/Types/SongDrawerTab";

import type { SongDrawerRequestCounts } from "../Interfaces/SongDrawerRequestCounts";

export class SongDrawerRequests
{
  static tab(before: SongDrawerRequestCounts, now: SongDrawerRequestCounts): SongDrawerTab | null
  {
    if (now.effects > before.effects) {
      return "effects";
    }

    return now.sound > before.sound ? "sound" : null;
  }
}
