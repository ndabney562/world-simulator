#if WORLD_SIM_CESIUM
using CesiumForUnity;
#endif
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using System.Text.RegularExpressions;
using WorldSim.Providers;

namespace WorldSim.Tests.EditMode
{
    [InitializeOnLoad]
    static class CesiumTestSceneCleanup
    {
        static CesiumTestSceneCleanup()
        {
            EditorSceneManager.sceneClosing += OnSceneClosing;
        }

        static void OnSceneClosing(Scene scene, bool removingScene)
        {
            if (!EditorApplication.isPlaying) return;
#if WORLD_SIM_CESIUM
            foreach (var cs in Object.FindObjectsByType<CesiumCreditSystem>(FindObjectsInactive.Include, FindObjectsSortMode.None))
            {
                if (cs != null) Object.DestroyImmediate(cs.gameObject);
            }
#endif
            foreach (var es in Object.FindObjectsByType<EventSystem>(FindObjectsInactive.Include, FindObjectsSortMode.None))
            {
                if (es != null) Object.DestroyImmediate(es.gameObject);
            }
        }
    }

    public sealed class ProvidersTests
    {
        [Test]
        public void ConfigureAnchorsGeoreferenceWithoutPhysicsColliders()
        {
            var host = new GameObject("EarthBackdropTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.622079256973, -74.030160593242, 0.0, enableStreaming: false);

#if WORLD_SIM_CESIUM
                Assert.That(backdrop.Georeference, Is.Not.Null);
                Assert.That(backdrop.Georeference.latitude, Is.EqualTo(40.622079256973).Within(1e-9));
                Assert.That(backdrop.Georeference.longitude, Is.EqualTo(-74.030160593242).Within(1e-9));
                Assert.That(backdrop.Georeference.height, Is.EqualTo(0.0).Within(1e-9));
#endif
                Assert.That(host.GetComponentsInChildren<Collider>(true), Is.Empty);
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void SetOriginRelocatesToAnyGlobalCityAndToggleFlipsState()
        {
            var host = new GameObject("EarthBackdropRelocateTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.622079256973, -74.030160593242, 0.0, enableStreaming: false);
                Assert.That(backdrop.BackdropEnabled, Is.False);

                backdrop.SetOrigin(35.6762, 139.6503, 12.5);
#if WORLD_SIM_CESIUM
                Assert.That(backdrop.Georeference.latitude, Is.EqualTo(35.6762).Within(1e-6));
                Assert.That(backdrop.Georeference.longitude, Is.EqualTo(139.6503).Within(1e-6));
                Assert.That(backdrop.Georeference.height, Is.EqualTo(12.5).Within(1e-6));
#endif

#if WORLD_SIM_CESIUM
                Assert.That(backdrop.ToggleBackdrop(), Is.True);
                Assert.That(backdrop.BackdropEnabled, Is.True);
                Assert.That(backdrop.ToggleBackdrop(), Is.False);
                Assert.That(backdrop.BackdropEnabled, Is.False);
#else
                Assert.That(backdrop.ToggleBackdrop(), Is.False);
                Assert.That(backdrop.BackdropEnabled, Is.False);
#endif
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void WebTilesStatusParsesReadyAndUnavailableAndRejectsMalformed()
        {
            Assert.That(WebTilesBridge.TryParseStatus("ready:-30.25:40.6:-74.0", out bool ready, out double ground, out _), Is.True);
            Assert.That(ready, Is.True); Assert.That(ground, Is.EqualTo(-30.25).Within(1e-9));
            Assert.That(WebTilesBridge.TryParseStatus("unavailable:no-token", out ready, out _, out string reason), Is.True);
            Assert.That(ready, Is.False); Assert.That(reason, Is.EqualTo("no-token"));
            foreach (string bad in new[] { null, "", "ready", "ready:abc", "ready:NaN", "ready:Infinity", "unavailable", "ok:1" })
                Assert.That(WebTilesBridge.TryParseStatus(bad, out _, out _, out _), Is.False, "rejects: " + bad);
        }

        [Test]
        public void WebTilesStatusHandlerFallsBackOnUnavailableAndIgnoresMalformedOrInactiveReady()
        {
            var host = new GameObject("WebTilesStatusTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.6221, -74.0302, 0.0, enableStreaming: false);
                backdrop.WebTilesStatus("ready:12");
                Assert.That(backdrop.TilesReady, Is.False, "ready is ignored when the page was never asked to stream");
                backdrop.WebTilesStatus("garbage");
                Assert.That(backdrop.TilesUnavailable, Is.False);
                LogAssert.Expect(LogType.Warning, new Regex("unavailable \\(no-token\\)"));
                backdrop.WebTilesStatus("unavailable:no-token");
                Assert.That(backdrop.TilesUnavailable, Is.True);
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
            }
            finally { Object.DestroyImmediate(host); }
        }

        [Test]
        public void StreetViewIsCloseAndTilesAreBehindOnlyInTheCityTier()
        {
            WebTilesBridge.StreetView(new Vector3(5, 0.85f, 7), out var target, out float distance, out float pitch);
            Assert.That(target, Is.EqualTo(new Vector3(5, 1.2f, 7)));
            Assert.That(distance, Is.LessThanOrEqualTo(100f), "close enough that residents are visible");
            Assert.That(pitch, Is.InRange(10f, 60f));
            Assert.That(WorldSim.Rendering.SliceDemo.TilesDrawnByPage(true, false), Is.True);
            Assert.That(WorldSim.Rendering.SliceDemo.TilesDrawnByPage(true, true), Is.False, "space tiers never show city tiles");
            Assert.That(WorldSim.Rendering.SliceDemo.TilesDrawnByPage(false, false), Is.False);
        }

        [Test]
        public void DefaultsToGooglePhotorealistic3DTilesAssetId()
        {
            Assert.That(CesiumEarthBackdrop.GooglePhotorealistic3DTilesIonAssetId, Is.EqualTo(2275207L));
            var host = new GameObject("GoogleTilesDefaultTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                Assert.That(backdrop.UseGooglePhotorealistic3DTiles, Is.True);
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void FailedGroundAlignmentRetriesThenFallsBackInsteadOfShowingUnalignedTiles()
        {
            Assert.That(CesiumEarthBackdrop.MaxAlignAttempts, Is.GreaterThanOrEqualTo(2));
            for (int failures = 1; failures < CesiumEarthBackdrop.MaxAlignAttempts; failures++)
                Assert.That(CesiumEarthBackdrop.AlignFailureIsFinal(failures), Is.False, "retry after failure " + failures);
            Assert.That(CesiumEarthBackdrop.AlignFailureIsFinal(CesiumEarthBackdrop.MaxAlignAttempts), Is.True);
            // Unaligned tiles are never primary: tilesReady stays false until a sample succeeds.
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, true, true, false, false), Is.EqualTo(CityViewMode.ProceduralFallback));
        }

        [Test]
        public void CityViewPolicyMakesPhotorealTilesPrimaryOnlyWhenEveryConditionHolds()
        {
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, true, true, false, true), Is.EqualTo(CityViewMode.PhotorealisticTiles));
            // Each missing condition falls back to the procedural city.
            Assert.That(CesiumEarthBackdrop.ResolveCityView(false, true, true, false, true), Is.EqualTo(CityViewMode.ProceduralFallback), "unsupported platform (WebGL)");
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, false, true, false, true), Is.EqualTo(CityViewMode.ProceduralFallback), "no token / offline");
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, true, false, false, true), Is.EqualTo(CityViewMode.ProceduralFallback), "Google tiles not selected");
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, true, true, true, true), Is.EqualTo(CityViewMode.ProceduralFallback), "tiles failed to load");
            Assert.That(CesiumEarthBackdrop.ResolveCityView(true, true, true, false, false), Is.EqualTo(CityViewMode.ProceduralFallback), "tiles still streaming");
        }

        [Test]
        public void NoTokenOrOfflineConfigureShowsProceduralFallback()
        {
            var host = new GameObject("CityViewNoTokenTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.622079256973, -74.030160593242, 0.0, enableStreaming: false);
                Assert.That(backdrop.BackdropEnabled, Is.False);
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
                Assert.That(backdrop.TilesArePrimary, Is.False);
                backdrop.MarkTilesReady();
                Assert.That(backdrop.TilesArePrimary, Is.False, "ready tiles never win while streaming is off");
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void TilesBecomePrimaryWhenLoadedAndFallBackForGoodOnFailure()
        {
            var host = new GameObject("CityViewFallbackTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.622079256973, -74.030160593242, 0.0, enableStreaming: false);
                int changes = 0;
                CityViewMode last = backdrop.CityView;
                backdrop.CityViewChanged += m => { changes++; last = m; };
                backdrop.SetBackdropEnabled(true);
                backdrop.MarkTilesReady();
#if WORLD_SIM_CESIUM
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.PhotorealisticTiles));
                Assert.That(last, Is.EqualTo(CityViewMode.PhotorealisticTiles));
                Assert.That(changes, Is.GreaterThanOrEqualTo(1));
#else
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
#endif
                LogAssert.Expect(LogType.Warning, new Regex("Google Photorealistic 3D Tiles unavailable \\(HTTP 403\\)"));
                backdrop.ReportTilesUnavailable("HTTP 403");
                Assert.That(backdrop.TilesUnavailable, Is.True);
                Assert.That(backdrop.UseGooglePhotorealistic3DTiles, Is.False);
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
                Assert.That(last, Is.EqualTo(CityViewMode.ProceduralFallback));
                backdrop.MarkTilesReady();
                Assert.That(backdrop.TilesArePrimary, Is.False, "failure is sticky for the session");
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void MovingToAnotherCityRestreamsButSmallMovesKeepAlignedGround()
        {
            Assert.That(CesiumEarthBackdrop.SurfaceDistanceMeters(40.6221, -74.0302, 35.6762, 139.6503), Is.GreaterThan(10_000_000.0));
            Assert.That(CesiumEarthBackdrop.SurfaceDistanceMeters(40.6221, -74.0302, 40.6230, -74.0302), Is.LessThan(CesiumEarthBackdrop.OriginResetDistanceMeters));
            var host = new GameObject("CityViewOriginTest");
            try
            {
                var backdrop = host.AddComponent<CesiumEarthBackdrop>();
                backdrop.Configure(40.622079256973, -74.030160593242, -30.0, enableStreaming: false);
                backdrop.SetBackdropEnabled(true);
                backdrop.MarkTilesReady();
                Assert.That(backdrop.TilesReady, Is.True);

                backdrop.SetOrigin(40.6230, -74.0302, 0.0);
                Assert.That(backdrop.TilesReady, Is.True, "same city keeps streamed tiles");
                Assert.That(backdrop.OriginHeight, Is.EqualTo(-30.0).Within(1e-9), "same city keeps the aligned ground height");

                backdrop.SetOrigin(35.6762, 139.6503, 0.0);
                Assert.That(backdrop.TilesReady, Is.False, "a new city shows the procedural city until its tiles load");
                Assert.That(backdrop.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
                Assert.That(backdrop.OriginHeight, Is.EqualTo(0.0).Within(1e-9));
            }
            finally
            {
                Object.DestroyImmediate(host);
            }
        }
    }
}
