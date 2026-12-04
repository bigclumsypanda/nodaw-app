import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { WELCOME_TOUR_SLIDES } from "@/Views/Models/App/Config/WelcomeTourConfig";
import { i18n } from "@/Views/Translations";

describe("WELCOME_TOUR_SLIDES", () => {
  it("numbers every point of a screenshot with one marker, words every point and ships both themes of every capture", () => {
    for (const slide of WELCOME_TOUR_SLIDES) {
      const key = `onboarding:slides.${slide.id}.points`;

      expect(i18n.exists(`${key}.p${slide.points + 1}`), `${slide.id} has more points than it shows`).toBe(false);

      for (let point = 1; point <= slide.points; point++) {
        expect(i18n.exists(`${key}.p${point}`), `${slide.id} point ${point}`).toBe(true);
      }

      if (slide.media.kind === "screenshot") {
        expect(slide.media.markers, slide.id).toHaveLength(slide.points);
        expect(existsSync(`public/tour/${slide.media.image}-light.webp`) && existsSync(`public/tour/${slide.media.image}-dark.webp`), slide.media.image).toBe(true);
      }
    }
  });
});
