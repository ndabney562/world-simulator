using System;
using System.IO;
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
using CesiumForUnity;
#endif
using UnityEngine;

namespace WorldSim.Providers
{
    /// <summary>
    /// Isolated real-Earth visual backdrop powered by Cesium for Unity (ADR 0041).
    /// Anchors a CesiumGeoreference at the active region's WGS84 origin and streams
    /// Cesium World Terrain + Bing Maps Aerial + Cesium OSM Buildings when an ion token
    /// is available in local/env config. Pure presentation: zero simulation state coupling.
    /// </summary>
    public sealed class CesiumEarthBackdrop : MonoBehaviour
    {
        public const long WorldTerrainIonAssetId = 1;
        public const long BingAerialIonAssetId = 2;
        public const long OsmBuildingsIonAssetId = 96188;
        public const long GooglePhotorealistic3DTilesIonAssetId = 2275207;

        public bool UseGooglePhotorealistic3DTiles { get; set; } = true;

        GameObject root;
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
        CesiumGeoreference georeference;
        Cesium3DTileset terrainTileset;
        Cesium3DTileset buildingsTileset;
        Cesium3DTileset googlePhotorealisticTileset;
        string activeToken;
        bool fallbackActivated;
        bool failureSubscribed;
#endif

        public bool IsSupported =>
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            true;
#else
            false;
#endif
        public bool BackdropEnabled { get; private set; }
        public bool HasToken { get; private set; }
        public double OriginLatitude { get; private set; }
        public double OriginLongitude { get; private set; }
        public double OriginHeight { get; private set; }
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
        public CesiumGeoreference Georeference => georeference;
#endif

        public static string ResolveIonToken()
        {
            string env = Environment.GetEnvironmentVariable("WORLD_SIM_CESIUM_ION_TOKEN");
            if (!string.IsNullOrWhiteSpace(env)) return env.Trim();

            string persistent = Path.Combine(Application.persistentDataPath, "cesium-ion-token.txt");
            if (File.Exists(persistent))
            {
                string text = File.ReadAllText(persistent).Trim();
                if (!string.IsNullOrEmpty(text)) return text;
            }

#if UNITY_EDITOR
            DirectoryInfo parent = Directory.GetParent(Application.dataPath);
            if (parent != null)
            {
                string editorPath = Path.Combine(parent.FullName, "UserSettings", "cesium-ion-token.txt");
                if (File.Exists(editorPath))
                {
                    string text = File.ReadAllText(editorPath).Trim();
                    if (!string.IsNullOrEmpty(text)) return text;
                }
            }
#endif
            return null;
        }

        public void Configure(double latitude, double longitude, double ellipsoidalHeight, bool enableStreaming = true)
        {
#if !WORLD_SIM_CESIUM || (UNITY_WEBGL && !UNITY_EDITOR)
            OriginLatitude = latitude;
            OriginLongitude = longitude;
            OriginHeight = ellipsoidalHeight;
            HasToken = false;
            BackdropEnabled = false;
            return;
#else
            EnsureRoot();
            SetOrigin(latitude, longitude, ellipsoidalHeight);

            string token = ResolveIonToken();
            HasToken = !string.IsNullOrEmpty(token);
            bool stream = enableStreaming && HasToken && !Application.isBatchMode;

            if (stream) EnsureTilesets(token);
            SetBackdropEnabled(stream);
#endif
        }

        public void SetOrigin(double latitude, double longitude, double ellipsoidalHeight)
        {
            OriginLatitude = latitude;
            OriginLongitude = longitude;
            OriginHeight = ellipsoidalHeight;
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            EnsureRoot();
            georeference.latitude = latitude;
            georeference.longitude = longitude;
            georeference.height = ellipsoidalHeight;
#endif
        }

        public void SetBackdropEnabled(bool enabled)
        {
#if !WORLD_SIM_CESIUM || (UNITY_WEBGL && !UNITY_EDITOR)
            BackdropEnabled = false;
#else
            BackdropEnabled = enabled;
            bool useGoogle = UseGooglePhotorealistic3DTiles && !fallbackActivated;
            if (googlePhotorealisticTileset != null) googlePhotorealisticTileset.gameObject.SetActive(enabled && useGoogle);
            if (terrainTileset != null) terrainTileset.gameObject.SetActive(enabled && !useGoogle);
            if (buildingsTileset != null) buildingsTileset.gameObject.SetActive(enabled && !useGoogle);
#endif
        }

        public bool ToggleBackdrop()
        {
            SetBackdropEnabled(!BackdropEnabled);
            return BackdropEnabled;
        }

#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
        void EnsureRoot()
        {
            if (root != null && georeference != null) return;
            root = new GameObject("CesiumEarthRoot");
            root.transform.SetParent(transform, false);
            georeference = root.AddComponent<CesiumGeoreference>();
        }

        void EnsureTilesets(string token)
        {
            activeToken = token;
            if (UseGooglePhotorealistic3DTiles && !fallbackActivated)
            {
                if (!failureSubscribed)
                {
                    Cesium3DTileset.OnCesium3DTilesetLoadFailure += HandleTilesetLoadFailure;
                    failureSubscribed = true;
                }
                if (googlePhotorealisticTileset == null)
                {
                    var googleGo = new GameObject("GooglePhotorealistic3DTiles");
                    googleGo.transform.SetParent(root.transform, false);
                    googlePhotorealisticTileset = googleGo.AddComponent<Cesium3DTileset>();
                    googlePhotorealisticTileset.ionAssetID = GooglePhotorealistic3DTilesIonAssetId;
                    googlePhotorealisticTileset.ionAccessToken = token;
                    googlePhotorealisticTileset.createPhysicsMeshes = false;
                }
                return;
            }

            EnsureLegacyTilesets(token);
        }

        void EnsureLegacyTilesets(string token)
        {
            if (string.IsNullOrEmpty(token)) return;
            if (terrainTileset == null)
            {
                var terrainGo = new GameObject("CesiumWorldTerrain");
                terrainGo.transform.SetParent(root.transform, false);
                terrainTileset = terrainGo.AddComponent<Cesium3DTileset>();
                terrainTileset.ionAssetID = WorldTerrainIonAssetId;
                terrainTileset.ionAccessToken = token;
                terrainTileset.createPhysicsMeshes = false;

                var aerial = terrainGo.AddComponent<CesiumIonRasterOverlay>();
                aerial.ionAssetID = BingAerialIonAssetId;
                aerial.ionAccessToken = token;
            }

            if (buildingsTileset == null)
            {
                var buildingsGo = new GameObject("CesiumOsmBuildings");
                buildingsGo.transform.SetParent(root.transform, false);
                buildingsTileset = buildingsGo.AddComponent<Cesium3DTileset>();
                buildingsTileset.ionAssetID = OsmBuildingsIonAssetId;
                buildingsTileset.ionAccessToken = token;
                buildingsTileset.createPhysicsMeshes = false;
            }
        }

        void HandleTilesetLoadFailure(Cesium3DTilesetLoadFailureDetails details)
        {
            if (fallbackActivated || googlePhotorealisticTileset == null || details.tileset != googlePhotorealisticTileset)
                return;

            fallbackActivated = true;
            UseGooglePhotorealistic3DTiles = false;
            googlePhotorealisticTileset.gameObject.SetActive(false);
            Debug.LogWarning($"Google Photorealistic 3D Tiles unavailable (HTTP {details.httpStatusCode}); falling back to World Terrain + OSM Buildings.");
            EnsureLegacyTilesets(activeToken);
            if (BackdropEnabled)
            {
                if (terrainTileset != null) terrainTileset.gameObject.SetActive(true);
                if (buildingsTileset != null) buildingsTileset.gameObject.SetActive(true);
            }
        }

        void OnDestroy()
        {
            if (failureSubscribed)
            {
                Cesium3DTileset.OnCesium3DTilesetLoadFailure -= HandleTilesetLoadFailure;
                failureSubscribed = false;
            }
            if (root != null)
            {
                if (Application.isPlaying) Destroy(root);
                else DestroyImmediate(root);
                root = null;
            }
            georeference = null;
            terrainTileset = null;
            buildingsTileset = null;
            googlePhotorealisticTileset = null;
#if UNITY_EDITOR
            // CesiumCreditSystemUI spawns a default EventSystem in Play Mode; clean it up on scene teardown
            // so PlayMode-in-EditMode tests do not see leftover scene objects.
            var credits = FindObjectsByType<CesiumCreditSystem>(FindObjectsSortMode.None);
            foreach (var c in credits)
            {
                if (c != null) DestroyImmediate(c.gameObject);
            }
            var eventSystem = GameObject.Find("EventSystem");
            if (eventSystem != null) DestroyImmediate(eventSystem);
#endif
        }
#endif
    }
}
