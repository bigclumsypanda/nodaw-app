import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { UserLibraryImporter } from "@/Application/Content/Models/UserLibraryImporter";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind, ContentPackSummary, ContentVerifyResult } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";
import { DEFAULT_CONTENT_PREFERENCE } from "@/Application/Preferences/Config/ContentPreferenceConfig";
import type { ContentPreference } from "@/Application/Preferences/Interfaces/ContentPreference";
import type { StudioSetupPreference } from "@/Application/Preferences/Interfaces/StudioSetupPreference";
import { DOWNLOAD_CANCELLED_MESSAGE } from "@/Views/Models/Content/Config/ContentDownloadConfig";

import { PreferencesContext } from "../Preferences/preferences-context";
import { ContentContext } from "./content-context";
import type { ContentLibrary } from "./Interfaces/ContentLibrary";
import type { ContentProviderProps } from "./Interfaces/ContentProviderProps";

export function ContentProvider({ bridge, children }: ContentProviderProps)
{
  const preferences = useContext(PreferencesContext);
  const [root, setRoot] = useState("");
  const [packs, setPacks] = useState<readonly ContentPackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [index, setIndex] = useState<ContentIndex | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [modelKinds, setModelKinds] = useState<readonly ContentModelKind[] | null>(null);
  const [preference, setPreference] = useState<ContentPreference>(DEFAULT_CONTENT_PREFERENCE);
  const [preferenceLoaded, setPreferenceLoaded] = useState(preferences === null);
  const [downloads, setDownloads] = useState<ReadonlyMap<string, ContentProgress | null>>(new Map());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const cancelled = useRef(new Set<string>());
  const preferenceRef = useRef<ContentPreference>(DEFAULT_CONTENT_PREFERENCE);
  const preferenceChanged = useRef(false);
  const preferenceWrites = useRef<Promise<void>>(Promise.resolve());

  const catalog = useMemo(() =>
    new ContentCatalog(packs, {
      index: index?.packs ?? [],
      notOffered: preference.notOffered,
      disabled: preference.disabled,
      hiddenInstruments: preference.hiddenInstruments ?? [],
      soundGeneration: preference.soundGeneration,
      ...(modelKinds === null ? {} : { modelKinds }),
    }), [index, modelKinds, packs, preference]);

  const catalogRef = useRef(catalog);

  catalogRef.current = catalog;

  const fail = useCallback((error: unknown): void => {
    setLastError(error instanceof Error ? error.message : String(error));
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [nextRoot, nextPacks] = await Promise.all([bridge.contentRoot(), bridge.list()]);

      setRoot(nextRoot);
      setPacks(nextPacks);
      setLastError(null);
    } catch (error) {
      fail(error);
    } finally {
      setLoading(false);
    }
  }, [bridge, fail]);

  const libraries = useMemo(() => new UserLibraryImporter(bridge, refresh), [bridge, refresh]);

  const refreshIndex = useCallback(async (): Promise<void> => {
    try {
      setIndex(await bridge.index());
      setIndexError(null);
    } catch (error) {
      setIndexError(error instanceof Error ? error.message : String(error));
    }
  }, [bridge]);

  useEffect(() => {
    void bridge.modelKinds().then(setModelKinds).catch(() => setModelKinds(null));
  }, [bridge]);

  useEffect(() => {
    void refresh();

    void preferences
      ?.getContent()
      .then((stored) => {
        if (!preferenceChanged.current) {
          preferenceRef.current = stored;
          setPreference(stored);
        }
      })
      .finally(() => setPreferenceLoaded(true));

    void refreshIndex();

    const onFocus = (): void => {
      void refresh();
    };

    window.addEventListener("focus", onFocus);

    return () => window.removeEventListener("focus", onFocus);
  }, [preferences, refresh, refreshIndex]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void bridge.listenForContentProgress((progress) => {
      libraries.progress(progress);
      setDownloads((current) => (current.has(progress.id) ? new Map(current).set(progress.id, progress) : current));
    }).then((stop) => {
      if (disposed) {
        stop();

        return;
      }

      unlisten = stop;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge, libraries]);

  // Builds on the latest in-memory choice and keeps write order, so quick toggles of two packs both persist.
  const updatePreference = useCallback((change: (current: ContentPreference) => ContentPreference): Promise<void> => {
    const next = change(preferenceRef.current);

    preferenceRef.current = next;
    preferenceChanged.current = true;
    setPreference(next);
    preferenceWrites.current = preferenceWrites.current.then(() => preferences?.setContent(next)).catch(fail);

    return preferenceWrites.current;
  }, [fail, preferences]);

  const install = useCallback(async (): Promise<void> => {
    setBusy(true);

    try {
      const source = await bridge.pickContentSource();

      if (source === null) {
        return;
      }

      await bridge.install(source);
      await refresh();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }, [bridge, fail, refresh]);

  const download = useCallback((ids: readonly string[]): Promise<void> => {
    const fresh = ids.filter((id) => !downloads.has(id));

    setDownloads((current) => {
      const next = new Map(current);

      for (const id of fresh) {
        next.set(id, null);
      }

      return next;
    });

    for (const id of fresh) {
      cancelled.current.delete(id);

      queue.current = queue.current.then(async () => {
        try {
          if (cancelled.current.has(id)) {
            return;
          }

          await bridge.download(id, preferenceRef.current.acceptedTerms[id] !== undefined);
          await refresh();
        } catch (error) {
          if (!(error instanceof Error && error.message === DOWNLOAD_CANCELLED_MESSAGE)) {
            fail(error);
          }
        } finally {
          setDownloads((current) => {
            const next = new Map(current);

            next.delete(id);

            return next;
          });
        }
      });
    }

    return queue.current;
  }, [bridge, downloads, fail, refresh]);

  const cancelDownload = useCallback(async (id: string): Promise<void> => {
    cancelled.current.add(id);
    await bridge.cancelDownload(id);
  }, [bridge]);

  const remove = useCallback(async (id: string): Promise<void> => {
    setBusy(true);

    try {
      await bridge.remove(id);
      await updatePreference((current) => ({ ...current, acceptedTerms: Object.fromEntries(Object.entries(current.acceptedTerms).filter(([pack]) => pack !== id)) }));
      await refresh();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }, [bridge, fail, refresh, updatePreference]);

  const verify = useCallback(async (id: string): Promise<ContentVerifyResult> => {
    const result = await bridge.verify(id);

    await refresh();

    return result;
  }, [bridge, refresh]);

  const setOffered = useCallback(
    (id: string, offered: boolean): Promise<void> =>
      updatePreference((current) => ({ ...current, notOffered: offered ? current.notOffered.filter((entry) => entry !== id) : [...new Set([...current.notOffered, id])] })),
    [updatePreference],
  );

  const setEnabled = useCallback(
    (id: string, enabled: boolean): Promise<void> =>
      updatePreference((current) => ({ ...current, disabled: enabled ? current.disabled.filter((entry) => entry !== id) : [...new Set([...current.disabled, id])] })),
    [updatePreference],
  );

  const setInstrumentsOffered = useCallback((ids: readonly string[], offered: boolean): Promise<void> =>
    updatePreference((current) => {
      const hidden = new Set(current.hiddenInstruments ?? []);

      for (const id of ids) {
        if (offered) {
          hidden.delete(id);
        } else {
          hidden.add(id);
        }
      }

      return { ...current, hiddenInstruments: [...hidden] };
    }), [updatePreference]);

  const acceptTerms = useCallback(
    (id: string): Promise<void> => updatePreference((current) => ({ ...current, acceptedTerms: { ...current.acceptedTerms, [id]: new Date().toISOString() }, soundGeneration: true })),
    [updatePreference],
  );

  const setSoundGeneration = useCallback((on: boolean): Promise<void> => updatePreference((current) => ({ ...current, soundGeneration: on })), [updatePreference]);

  const answerCoreOffer = useCallback((): Promise<void> => updatePreference((current) => ({ ...current, coreOfferAnswered: true })), [updatePreference]);

  const setStudioSetup = useCallback((change: Partial<StudioSetupPreference>): Promise<void> => updatePreference((current) => ({ ...current, studioSetup: { ...current.studioSetup, ...change } })), [
    updatePreference,
  ]);

  const demo = useCallback((id: string): Promise<string> => bridge.demo(id), [bridge]);

  const clearError = useCallback((): void => setLastError(null), []);

  const getCatalog = useCallback((): ContentCatalog => catalogRef.current, []);

  const value = useMemo<ContentLibrary>(() => ({
    root,
    packs,
    catalog,
    loading,
    busy,
    lastError,
    index,
    indexError,
    preference,
    preferenceLoaded,
    downloads,
    refresh,
    refreshIndex,
    install,
    download,
    cancelDownload,
    remove,
    verify,
    setOffered,
    setEnabled,
    setInstrumentsOffered,
    answerCoreOffer,
    setStudioSetup,
    acceptTerms,
    setSoundGeneration,
    demo,
    clearError,
    libraries,
    getCatalog,
  }), [
    acceptTerms,
    answerCoreOffer,
    setStudioSetup,
    busy,
    cancelDownload,
    catalog,
    clearError,
    demo,
    download,
    downloads,
    getCatalog,
    index,
    indexError,
    install,
    lastError,
    libraries,
    loading,
    packs,
    preference,
    preferenceLoaded,
    refresh,
    refreshIndex,
    remove,
    root,
    setEnabled,
    setInstrumentsOffered,
    setOffered,
    setSoundGeneration,
    verify,
  ]);

  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
}
