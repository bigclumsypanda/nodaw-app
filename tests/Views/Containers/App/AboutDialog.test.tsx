// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AboutDialog } from "@/Views/Containers/App/AboutDialog";
import { LICENSE_TEXT } from "@/Views/Models/Legal/LegalDocuments";
import { I18nInitializer } from "@/Views/Translations";

function renderDialog(version = "0.1.0"): { onClose: () => void }
{
  const onClose = vi.fn();

  render(<AboutDialog version={version} onClose={onClose} />);

  return { onClose };
}

describe("AboutDialog", () => {
  it("shows the product name, live version, and copyright without a website row", () => {
    I18nInitializer.setup("en");
    renderDialog("0.4.2");

    expect(screen.getByTestId("about-dialog")).toHaveTextContent("NoDAW");
    expect(screen.getByTestId("about-dialog")).toHaveTextContent("Version 0.4.2 Beta");
    expect(screen.getByTestId("about-dialog")).toHaveTextContent("© 2026 Andrii Plaksin. Released under the MIT License.");
    expect(screen.getByTestId("about-dialog")).toHaveTextContent("NoDAW is free and open source under the MIT License");
    expect(screen.queryByTestId("legal-document-dialog")).not.toBeInTheDocument();
  });

  it("opens the canonical bundled license text", async () => {
    I18nInitializer.setup("en");
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "License" }));

    const viewer = await screen.findByTestId("legal-document-dialog");
    expect(viewer).toHaveTextContent("MIT License");

    for (const line of LICENSE_TEXT.split("\n").filter((candidate) => candidate.trim().length > 0).slice(0, 3)) {
      expect(viewer).toHaveTextContent(line.trim());
    }
  });

  it("opens the third-party notices on demand", async () => {
    I18nInitializer.setup("en");
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Third-party licenses" }));

    const viewer = await screen.findByTestId("legal-document-dialog");
    await waitFor(() => expect(viewer.textContent).toContain("Third-Party Notices"));
  });

  it("says what NoDAW does with third-party plugins and their licenses", async () => {
    I18nInitializer.setup("en");
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Plugins and licenses" }));

    const viewer = await screen.findByTestId("legal-document-dialog");

    expect(viewer).toHaveTextContent("NoDAW ships no third-party plugins");
    expect(viewer).toHaveTextContent("not legal advice");
  });
});
