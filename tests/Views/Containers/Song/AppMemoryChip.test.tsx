import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AppMemoryChip } from "@/Views/Containers/Song/AppMemoryChip";

const GIB = 1024 ** 3;

describe("AppMemoryChip", () => {
  it("shows NoDAW's memory, its share of the computer's and how full the computer is, red when it runs short", async () => {
    const memory = { getMemoryUsage: () => Promise.resolve(2 * GIB), getSystemMemory: () => Promise.resolve({ total: 32 * GIB, available: 2 * GIB }) };

    render(<AppMemoryChip memory={memory} />);

    const chip = await screen.findByTestId("app-memory");

    expect(chip).toHaveTextContent("RAM 2.0 GiB");
    expect(chip.className).toContain("text-destructive");

    fireEvent.focus(chip);

    const details = (await screen.findAllByTestId("app-memory-details"))[0];

    expect(details).toHaveTextContent(/NoDAW.*6\.3%.*Computer.*94%/u);
    expect(details).toHaveTextContent("Low on memory");
  });
});
