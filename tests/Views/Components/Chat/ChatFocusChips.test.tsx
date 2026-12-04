import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChatFocusChips } from "@/Views/Components/Chat/ChatFocusChips";

describe("ChatFocusChips", () => {
  it("drops a chip from the focus and renders nothing without a selection", () => {
    const onRemove = vi.fn();
    const chip = { id: "track:drums", kind: "track" as const, label: "drums" };
    const view = render(<ChatFocusChips chips={[chip, { id: "part:intro#1", kind: "part", label: "intro#1" }]} onRemove={onRemove} />);

    fireEvent.click(screen.getByRole("button", { name: "Remove drums from the focus" }));
    expect(onRemove).toHaveBeenCalledWith(chip);

    view.rerender(<ChatFocusChips chips={[]} onRemove={onRemove} />);
    expect(screen.queryByTestId("chat-focus-chips")).toBeNull();
  });
});
