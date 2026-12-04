import { describe, expect, it } from "vitest";

import { PluginDiagnostics } from "@/Application/Diagnostics/Models/PluginDiagnostics";

describe("PluginDiagnostics.withoutPaths", () => {
  it.each([
    ["failed to load /home/review user/private synth/plugin.clap", "failed to load …/plugin.clap"],
    ["failed to load /home/review middle user/private synth/plugin.clap", "failed to load …/plugin.clap"],
    ["failed to load C:\\Users\\Review User\\Private Synth\\plugin.clap", "failed to load …/plugin.clap"],
    ["failed to load C:\\Users\\Review Middle User\\Private Synth\\plugin.clap", "failed to load …/plugin.clap"],
    ["cannot open \\\\server\\private\\plugin.clap: denied", "cannot open …/plugin.clap: denied"],
    ["log at ~/.config/Synth Co/log.txt, retrying", "log at …/log.txt, retrying"],
    ["log at ~/.config/Synth Company Two/Presets/log.txt, retrying", "log at …/log.txt, retrying"],
    ["copy /home/private/source.clap to /opt/private/target.clap", "copy …/source.clap to …/target.clap"],
    ["loading file:///opt/private plugins/Synth.clap (cached)", "loading …/Synth.clap (cached)"],
    ["crashed while scanning /usr/lib/clap/My Synth.clap now", "crashed while scanning …/My Synth.clap now"],
    ["the plugin crashed while scanning (signal 11)", "the plugin crashed while scanning (signal 11)"],
    ["ratio 1/2 at https://example.com/help", "ratio 1/2 at https://example.com/help"],
  ])("%s", (text, expected) => {
    expect(PluginDiagnostics.withoutPaths(text)).toBe(expected);
  });
});
