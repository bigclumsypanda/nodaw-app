import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { GeneratedSoundCredits } from "@/Application/Audio/Models/GeneratedSoundCredits";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ContentCredits } from "@/Application/Content/Models/ContentCredits";
import { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";
import type { SongExportInput } from "@/Views/Models/Song/Interfaces/SongExportInput";
import type { ExportActivity } from "@/Views/Models/Song/Types/ExportActivity";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

import { useExportActivity } from "./useExportActivity";

export function useSongExport(input: SongExportInput): {
  readonly note: string | null;
  readonly setNote: (note: string | null) => void;
  readonly activity: ExportActivity | null;
  readonly dismissActivity: () => void;
  readonly exportingSong: boolean;
  readonly exportSongMp3: () => void;
  readonly exportTrackMp3: (tracks: readonly string[], name: string) => void;
  readonly exportLoop: (format: string) => void;
  readonly exportStems: (mode: "premaster" | "mastered") => void;
  readonly exportMidi: () => void;
  readonly exportGame: () => void;
  readonly exportDawproject: () => void;
  readonly exportReaper: () => void;
  readonly collectProject: () => void;
}
{
  const { t } = useTranslation("home");
  const preferences = usePreferences();
  const [note, setNote] = useState<string | null>(null);
  const exports = useExportActivity(input.analysis);
  const stop = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();

    stop.current = controller;

    return () => controller.abort(new Error("the song view closed"));
  }, []);

  const mixedPlan = async (current: RenderPlan, read: () => RenderPlan | null = () => input.session.currentPlan()): Promise<RenderPlan> => {
    await input.session.whenMixed(stop.current.signal);

    return read() ?? current;
  };

  const creditsOf = (plan: RenderPlan): string | null =>
    ContentCredits.build(
      plan.dependencies.map((dependency) => ({ id: dependency.id, version: dependency.version, hash: dependency.hash ?? "" })),
      input.content.catalog,
      GeneratedSoundCredits.of(plan, input.sounds()),
    );

  const creditsOfSongs = (plans: readonly RenderPlan[]): string | null =>
    ContentCredits.build(
      [...new Map(plans.flatMap((plan) => plan.dependencies).map((dependency) => [dependency.id, { id: dependency.id, version: dependency.version, hash: dependency.hash ?? "" }])).values()],
      input.content.catalog,
      [...new Set(plans.flatMap((plan) => GeneratedSoundCredits.of(plan, input.sounds())))],
    );

  const tagsOf = async (title?: string): Promise<SongTagValues> => {
    const project = input.project();
    const song = project.songs.find((entry) => entry.id === input.songId);

    return song === undefined ? {} : SongTagsBuilder.resolve(project, song, await preferences.getAuthorship(), title);
  };

  const warningsOf = (warnings: readonly string[]): string => (warnings.length === 0 ? "" : ` — ${warnings.join("; ")}`);

  const exportSongFile = (request: { readonly title: string; readonly suggestedName: string; readonly tagTitle?: string; readonly shape?: (plan: RenderPlan) => RenderPlan }): void => {
    const current = input.session.exportPlan();
    const analysis = input.analysis;

    if (current === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: request.title,
      failure: (message) => t("bootstrap.exportSongMp3Failed", { message }),
      run: async (rendering) => {
        const mixed = await mixedPlan(current, () => input.session.exportPlan());
        const plan = request.shape === undefined ? mixed : request.shape(mixed);
        const credits = creditsOf(plan);
        const tags = await tagsOf(request.tagTitle);

        rendering();

        const result = await analysis.exportSong({ plan, suggestedName: request.suggestedName, tags, ...(credits === null ? {} : { credits }) });

        return result === null ? null : t("bootstrap.exportSongMp3Done", { path: result.path });
      },
    });
  };

  const exportSongMp3 = (): void => exportSongFile({ title: t("bootstrap.exportProgress.titles.song"), suggestedName: input.exportName });

  const exportTrackMp3 = (tracks: readonly string[], name: string): void =>
    exportSongFile({
      title: t("bootstrap.exportProgress.titles.track", { name }),
      suggestedName: `${input.exportName} - ${name}`,
      tagTitle: `${input.project().songs.find((entry) => entry.id === input.songId)?.name ?? input.exportName} (${name})`,
      shape: (plan) => ({ ...plan, tracks: plan.tracks.map((track) => ({ ...track, solo: tracks.includes(track.id), mute: tracks.includes(track.id) ? false : track.mute })) }),
    });

  const exportLoop = (format: string): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;
    const engineLoop = input.engineLoop;

    if (current === null || engineLoop === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.loop"),
      failure: (message) => t("bootstrap.exportLoopFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const credits = creditsOf(plan);

        rendering();

        const result = await analysis.exportLoop({
          plan,
          fromFrame: engineLoop.start,
          periodFrames: engineLoop.end - engineLoop.start,
          suggestedName: `${input.exportName}-loop`,
          format,
          ...(input.loudnessTargetLufs === undefined ? {} : { targetLufs: input.loudnessTargetLufs }),
          ...(credits === null ? {} : { credits }),
        });

        if (result === null) {
          return null;
        }

        const policy = result.policy === "crossfade" ? t("bootstrap.exportLoopCrossfade") : t("bootstrap.exportLoopSteady");
        const lufs = result.integratedLufs === null ? t("bootstrap.exportLoopSilent") : `${result.integratedLufs.toFixed(1)} LUFS`;
        const truePeak = result.truePeakDb === null ? "–" : `${result.truePeakDb.toFixed(2)} dBTP`;
        const correction = result.loudnessCorrectionDb;
        const kept = input.manualLoudness ? ` — ${t("bootstrap.exportLoopManualLoudness")}` : "";
        let calibration = "";

        if (correction !== null && Math.abs(correction) >= 0.05) {
          calibration = ` — ${t("bootstrap.exportLoopCalibrated", { gain: `${correction > 0 ? "+" : ""}${correction.toFixed(1)}` })}`;
        }

        return `${t("bootstrap.exportLoopDone", { path: result.path, policy, lufs, truePeak })}${calibration}${kept}${warningsOf(result.warnings)}`;
      },
    });
  };

  const exportStems = (mode: "premaster" | "mastered"): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;

    if (current === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t(mode === "mastered" ? "bootstrap.exportProgress.titles.masteredStems" : "bootstrap.exportProgress.titles.stems"),
      failure: (message) => t("bootstrap.exportStemsFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const credits = creditsOf(plan);

        rendering();

        const result = await analysis.exportStems({ plan, mode, ...(credits === null ? {} : { credits }) });

        return result === null ? null : `${t("bootstrap.exportStemsDone", { count: result.files.length, directory: result.directory })}${warningsOf(result.warnings)}`;
      },
    });
  };

  const exportMidi = (): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;

    if (current === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.midi"),
      failure: (message) => t("bootstrap.exportMidiFailed", { message }),
      run: async (rendering) => {
        const mixed = await mixedPlan(current);
        const recorded = (kind: string): boolean => kind === "clip" || kind === "vinyl";
        const audio = mixed.tracks.filter((track) => recorded(track.instrument.kind)).map((track) => track.id);
        const plan = { ...mixed, tracks: mixed.tracks.filter((track) => !recorded(track.instrument.kind)) };
        const markers = input.parts.map((part) => ({ name: part.label, frame: part.startFrame }));

        rendering();

        const tags = await tagsOf();

        const result = await analysis.exportMidi({
          plan,
          markers,
          timeSignature: input.timeSignature,
          suggestedName: input.exportName,
          ...(tags.title === undefined ? {} : { title: tags.title }),
          ...(tags.copyright === undefined ? {} : { copyright: tags.copyright }),
        });

        if (result === null) {
          return null;
        }

        const done = t("bootstrap.exportMidiDone", { path: result.path, tracks: result.tracks, markers: result.markers });

        return audio.length === 0 ? done : `${done} ${t("bootstrap.exportMidiAudioLeftOut", { tracks: audio.join(", ") })}`;
      },
    });
  };

  const exportGame = (): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;
    const engineLoop = input.engineLoop;

    if (current === null || engineLoop === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.game"),
      failure: (message) => t("bootstrap.exportGameFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const credits = creditsOf(plan);

        const layers = plan.tracks
          .filter((track) => track.id.includes("/"))
          .map((track) => ({ name: track.id.split("/").slice(1).join("/"), track: track.id }));

        rendering();

        const result = await analysis.exportGame({
          plan,
          fromFrame: engineLoop.start,
          periodFrames: engineLoop.end - engineLoop.start,
          format: "wav16",
          tempoBpm: plan.tempoMap.bpm,
          meterNum: input.timeSignature.numerator,
          meterDen: input.timeSignature.denominator,
          layers,
          ...(input.loudnessTargetLufs === undefined ? {} : { targetLufs: input.loudnessTargetLufs }),
          ...(credits === null ? {} : { credits }),
        });

        if (result === null) {
          return null;
        }

        const versions = result.files.filter((file) => file.kind === "version").length;
        const layerCount = result.files.filter((file) => file.kind === "layer").length;

        return `${t("bootstrap.exportGameDone", { versions, layers: layerCount, directory: result.directory })}${warningsOf(result.warnings)}`;
      },
    });
  };

  const handoffMarkers = (): { name: string; frame: number; endFrame: number }[] => input.parts.map((part) => ({ name: part.label, frame: part.startFrame, endFrame: part.endFrame }));

  const exportDawproject = (): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;

    if (current === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.dawproject"),
      failure: (message) => t("bootstrap.exportDawprojectFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const credits = creditsOf(plan);
        const { cover: _cover, ...tags } = await tagsOf();

        rendering();

        const result = await analysis.exportDawproject({
          plan,
          markers: handoffMarkers(),
          timeSignature: input.timeSignature,
          title: input.exportName,
          suggestedName: input.exportName,
          tags,
          ...(credits === null ? {} : { credits }),
        });

        return result === null ? null : `${t("bootstrap.exportDawprojectDone", { path: result.path, tracks: result.tracks, audio: result.audioFiles })}${warningsOf(result.warnings)}`;
      },
    });
  };

  const exportReaper = (): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;

    if (current === null || analysis === undefined) {
      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.reaper"),
      failure: (message) => t("bootstrap.exportReaperFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const credits = creditsOf(plan);

        rendering();

        const result = await analysis.exportReaper({
          plan,
          markers: handoffMarkers(),
          timeSignature: input.timeSignature,
          suggestedName: input.exportName,
          ...(credits === null ? {} : { credits }),
        });

        return result === null ? null : t("bootstrap.exportReaperDone", { directory: result.directory, stems: result.stems, midi: result.midiFiles });
      },
    });
  };

  const collectProject = (): void => {
    const current = input.session.currentPlan();
    const analysis = input.analysis;
    const projectPath = input.projectPath;

    if (current === null || analysis === undefined) {
      return;
    }

    if (projectPath === null || input.projectStatus !== "saved") {
      setNote(t("bootstrap.collectProjectUnsaved"));

      return;
    }

    exports.start({
      title: t("bootstrap.exportProgress.titles.collect"),
      failure: (message) => t("bootstrap.collectProjectFailed", { message }),
      run: async (rendering) => {
        const plan = await mixedPlan(current);
        const songs = [{ id: input.songId, plan }, ...input.otherSongPlans()];
        const credits = creditsOfSongs(songs.map((song) => song.plan));

        rendering();

        const result = await analysis.collectProject({ projectPath, songs, dirty: false, ...(credits === null ? {} : { credits }) });

        if (result === null) {
          return null;
        }

        const included = result.packs.filter((pack) => pack.included).length;
        const frozen = result.frozenStems === null ? "" : `, ${t("bootstrap.collectProjectFrozen")}`;

        return `${t("bootstrap.collectProjectDone", { directory: result.directory, packs: included })}${frozen}`;
      },
    });
  };

  return {
    note,
    setNote,
    activity: exports.activity,
    dismissActivity: exports.dismiss,
    exportingSong: exports.busy,
    exportSongMp3,
    exportTrackMp3,
    exportLoop,
    exportStems,
    exportMidi,
    exportGame,
    exportDawproject,
    exportReaper,
    collectProject,
  };
}
