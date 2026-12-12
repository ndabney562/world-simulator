#if WORLD_SIM_CESIUM
using CesiumForUnity;
#endif
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.SceneManagement;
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
    }
}
