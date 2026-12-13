using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using WorldSim.Rendering;

namespace WorldSim.EditorTools
{
    /// <summary>
    /// Course Correction Step 2 check: plays RealBlock with live Google Photorealistic 3D Tiles,
    /// waits until the tiles are the primary view, and saves a frame of Bay Ridge (NYC) and of a
    /// Global City. Needs a Cesium ion token and the Editor GUI (tiles never stream in batch mode):
    /// python3 scripts/capture_tiles_frames.py --out DIR (clears stale lock files, kills a stalled
    /// editor), which runs Unity -projectPath apps/unity -executeMethod WorldSim.EditorTools.TilesFrameCapture.Run
    /// Frames go to WORLD_SIM_CAPTURE_DIR (default Builds/TilesCapture). The token is never logged.
    /// </summary>
    [InitializeOnLoad]
    public static class TilesFrameCapture
    {
        const string Key = "WorldSim.TilesFrameCapture.Step";
        const double TimeoutSeconds = 180.0;
        const double SettleSeconds = 12.0;
        static readonly (string id, string name)[] Cities = { ("", "Bay Ridge, NYC"), ("gb-london-soho", "Soho, London"), ("jp-tokyo-shibuya", "Shibuya, Tokyo") };

        static double phaseStart, readyAt;
        static int city;

        static TilesFrameCapture()
        {
            if (SessionState.GetInt(Key, 0) == 1) EditorApplication.update += Tick;
        }

        [MenuItem("WorldSim/Capture 3D Tiles frames")]
        public static void Run()
        {
            SessionState.SetInt(Key, 1);
            Application.runInBackground = true;
            Debug.Log("[TilesFrameCapture] opening RealBlock and entering play mode");
            EditorSceneManager.OpenScene("Assets/WorldSim/Scenes/RealBlock.unity");
            EditorApplication.EnterPlaymode();
        }

        static string OutputDir()
        {
            string dir = Environment.GetEnvironmentVariable("WORLD_SIM_CAPTURE_DIR");
            if (string.IsNullOrWhiteSpace(dir)) dir = Path.Combine(Directory.GetParent(Application.dataPath).FullName, "Builds", "TilesCapture");
            Directory.CreateDirectory(dir);
            return dir;
        }

        static void Finish(int code, string message)
        {
            Debug.Log("[TilesFrameCapture] " + message);
            EditorApplication.update -= Tick;
            SessionState.SetInt(Key, 0);
            if (Application.isBatchMode || Environment.GetEnvironmentVariable("WORLD_SIM_CAPTURE_EXIT") == "1")
                EditorApplication.Exit(code);
            else EditorApplication.ExitPlaymode();
        }

        static double lastBeat;

        static void Tick()
        {
            double now = EditorApplication.timeSinceStartup;
            if (now - lastBeat > 15.0)
            {
                lastBeat = now;
                Debug.Log("[TilesFrameCapture] waiting: playing=" + EditorApplication.isPlaying + " city=" + city);
            }
            if (!EditorApplication.isPlaying) return;
            // Keep the player loop running while the editor window is in the background.
            EditorApplication.QueuePlayerLoopUpdate();
            var demo = UnityEngine.Object.FindFirstObjectByType<SliceDemo>();
            if (phaseStart <= 0) phaseStart = now;
            if (demo == null || demo.EarthBackdrop == null) { if (now - phaseStart > TimeoutSeconds) Finish(2, "SliceDemo never started"); return; }
            var backdrop = demo.EarthBackdrop;
            if (!backdrop.HasToken) { Finish(3, "no Cesium ion token: the procedural fallback is showing, nothing to capture"); return; }
            if (backdrop.TilesUnavailable) { Finish(4, "Google tiles failed to load; procedural fallback is showing"); return; }
            if (!demo.TilesArePrimary)
            {
                if (now - phaseStart > TimeoutSeconds) Finish(5, "tiles did not load within " + TimeoutSeconds + " s for " + Cities[city].name);
                readyAt = 0;
                return;
            }
            if (readyAt <= 0) { readyAt = now; return; }
            if (now - readyAt < SettleSeconds) return;

            string file = Path.Combine(OutputDir(), "tiles-" + city + "-" + Cities[city].name.Split(',')[0].Replace(' ', '-').ToLowerInvariant() + ".png");
            Save(Camera.main, file);
            Debug.Log("[TilesFrameCapture] saved " + file + " (" + demo.ScaleLabel + ", view " + demo.CityView + ")");

            city++;
            if (city >= Cities.Length) { Finish(0, "captured " + Cities.Length + " frames"); return; }
            demo.SwitchToRegion(Cities[city].id, Cities[city].name);
            phaseStart = now;
            readyAt = 0;
        }

        static void Save(Camera cam, string file)
        {
            const int w = 1600, h = 900;
            var rt = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32);
            var previous = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();
            cam.targetTexture = previous;
            var active = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            tex.Apply();
            RenderTexture.active = active;
            File.WriteAllBytes(file, tex.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(tex);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
        }
    }
}
