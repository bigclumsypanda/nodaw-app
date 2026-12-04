// NoDAW game export importer (Unity 2022+ template).
//
// Put the export folder under Assets/NoDAW/ and run
// NoDAW -> Apply Game Audio Import Settings. The script resolves the
// manifest's relative file paths, applies the import settings Unity can apply
// and exposes the loop length for gameplay code.
//
// Unity has no per-clip loop import property: looping is a playback setting.
// Set AudioSource.loop = true and play from 0 for a seamless loop; the loop
// length is available as NoDawGameAudio.LoopFrames.
#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEngine;

public static class NoDawGameAudio
{
    public const string ManifestPath = "Assets/NoDAW/manifest.json";
    public const int SampleRate = 48000;

    /// Loop length in frames; gameplay code sets AudioSource.loop = true and
    /// plays from 0 for a seamless loop.
    public static int LoopFrames { get; private set; }

    [MenuItem("NoDAW/Apply Game Audio Import Settings")]
    public static void Apply()
    {
        if (AssetDatabase.LoadAssetAtPath<TextAsset>(ManifestPath) == null)
        {
            Debug.LogError($"NoDAW: no manifest at {ManifestPath}; copy the export folder under Assets/NoDAW/.");
            return;
        }

        var folder = Path.GetDirectoryName(ManifestPath).Replace('\\', '/');
        var manifest = JsonUtility.FromJson<NoDawManifest>(File.ReadAllText(ManifestPath));
        LoopFrames = manifest.loop.periodFrames;

        foreach (var relative in manifest.files)
        {
            var assetPath = $"{folder}/{relative}";
            var importer = AssetImporter.GetAtPath(assetPath) as AudioImporter;

            if (importer == null)
            {
                Debug.LogWarning($"NoDAW: {assetPath} has no AudioImporter; import it once, then re-run.");
                continue;
            }

            importer.forceToMono = false;
            importer.loadInBackground = true;
            importer.preloadAudioData = true;
            var settings = importer.defaultSampleSettings;
            settings.loadType = AudioClipLoadType.Streaming;
            importer.defaultSampleSettings = settings;
            importer.SaveAndReimport();
        }

        Debug.Log($"NoDAW: configured {manifest.files.Length} file(s); loop = {LoopFrames} frames ({LoopFrames / (float)SampleRate:F3} s).");
    }

    [System.Serializable]
    private class LoopInfo { public int startFrame; public int periodFrames; }

    [System.Serializable]
    private class NoDawManifest { public string[] files; public LoopInfo loop; }
}
#endif
