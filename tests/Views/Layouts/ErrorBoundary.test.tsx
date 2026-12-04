// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ErrorBoundary } from "@/Views/Layouts/ErrorBoundary";

describe("ErrorBoundary", () => {
  it("renders a diagnosable fallback when a child throws", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const Boom = () => {
      throw new Error("render exploded");
    };

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId("error-boundary")).toBeInTheDocument();
    expect(screen.getByText(/render exploded/)).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
