using System;
using System.IO;
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
using CesiumForUnity;
using Unity.Mathematics;
#endif
using UnityEngine;

namespace WorldSim.Providers
{
    /// <summary>
    /// Isolated real-Earth visual backdrop powered by Cesium for Unity (ADR 0041).
    /// Anchors a CesiumGeoreference at the active region's WGS84 origin and streams
    /// Cesium World Terrain + Bing Maps Aerial + Cesium OSM Buildings when an ion token
    /// is available in local/env config. Pure presentation: zero simulation state coupling.
    /// Course Correction Step 2: once Google Photorealistic 3D Tiles have streamed in and
    /// been ground-aligned, they are the primary city view (<see cref="CityView"/>); the
    /// procedural city is the offline / no-token / load-failure fallback.
    /// </summary>
    public enum CityViewMode
    {
        ProceduralFallback = 0,
        PhotorealisticTiles = 1,
    }

    public sealed class CesiumEarthBackdrop : MonoBehaviour
    {
        /// <summary>Moving the origin farther than this (metres) means a new city: tiles must stream again.</summary>
        public const double OriginResetDistanceMeters = 2000.0;

        /// <summary>
        /// The one rule for which city view is primary. Photorealistic tiles win whenever the
        /// platform supports Cesium, the backdrop is streaming, Google tiles are selected and have
        /// not failed, and the first view has loaded; otherwise the procedural city is shown.
        /// </summary>
        /// <summary>Ground-height samples tried before the tiles are reported unavailable.</summary>
        public const int MaxAlignAttempts = 3;

        /// <summary>
        /// After a failed ground-height sample: false = keep the procedural city and retry,
        /// true = give up and fall back for good. Tiles never become primary unaligned.
        /// </summary>
        public static bool AlignFailureIsFinal(int failuresSoFar) => failuresSoFar >= MaxAlignAttempts;

        /// <summary>Street camera: re-sample the ground once the followed resident has moved this far (metres).</summary>
        public const double StreetRealignMinMoveMeters = 6.0;
        /// <summary>Street camera: a re-aligned ground more than this far (metres) from the origin ground is a bad sample.</summary>
        public const double StreetGroundMaxOffsetMeters = 60.0;
        /// <summary>Street camera: tiles glide to a new ground height at most this fast (m/s), so a car roof or a kerb never pops the view.</summary>
        public const double StreetGroundGlideMetersPerSecond = 6.0;

        /// <summary>True when the street camera should sample the tiles' ground under the resident again.</summary>
        public static bool StreetRealignNeeded(bool aligned, double lastEast, double lastNorth, double east, double north)
        {
            if (!aligned) return true;
            double de = east - lastEast, dn = north - lastNorth;
            return de * de + dn * dn >= StreetRealignMinMoveMeters * StreetRealignMinMoveMeters;
        }

        /// <summary>Same 3-try rule as the origin alignment: after this many failed samples the street view keeps the origin ground.</summary>
        public static bool StreetAlignFailureIsFinal(int failuresSoFar) => failuresSoFar >= MaxAlignAttempts;

        /// <summary>A sampled street ground is used only when finite and within <see cref="StreetGroundMaxOffsetMeters"/> of the origin ground.</summary>
        public static bool StreetGroundPlausible(double sampledHeight, double originHeight)
            => !double.IsNaN(sampledHeight) && !double.IsInfinity(sampledHeight) && Math.Abs(sampledHeight - originHeight) <= StreetGroundMaxOffsetMeters;

        /// <summary>One glide step of the georeference height toward its target.</summary>
        public static double GlideHeight(double current, double target, double dt)
        {
            double max = StreetGroundGlideMetersPerSecond * Math.Max(0.0, dt);
            double d = target - current;
            return Math.Abs(d) <= max ? target : current + Math.Sign(d) * max;
        }

        /// <summary>True once the street camera has put local y = 0 on the ground under its resident.</summary>
        public bool StreetGroundAligned { get; private set; }

        public static CityViewMode ResolveCityView(bool supported, bool backdropEnabled, bool googleSelected, bool tilesUnavailable, bool tilesReady)
        {
            return supported && backdropEnabled && googleSelected && !tilesUnavailable && tilesReady
                ? CityViewMode.PhotorealisticTiles
                : CityViewMode.ProceduralFallback;
        }

        /// <summary>Great-circle distance in metres between two WGS84 points (haversine, mean Earth radius).</summary>
        public static double SurfaceDistanceMeters(double latA, double lonA, double latB, double lonB)
        {
            const double R = 6371008.8;
            double toRad = Math.PI / 180.0;
            double dLat = (latB - latA) * toRad, dLon = (lonB - lonA) * toRad;
            double h = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) + Math.Cos(latA * toRad) * Math.Cos(latB * toRad) * Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
            return 2 * R * Math.Asin(Math.Min(1.0, Math.Sqrt(h)));
        }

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
        System.Threading.Tasks.Task<CesiumSampleHeightResult> alignTask;
        int alignFailures;
        System.Threading.Tasks.Task<CesiumSampleHeightResult> streetTask;
        double streetTaskEast, streetTaskNorth, streetLastEast, streetLastNorth, streetTargetHeight;
        int streetFailures;
#endif
        /// <summary>WebGL: the page (CesiumJS in an iframe) streams the tiles; true once a token was found and the page was asked to begin.</summary>
        bool webTilesActive;

        public bool IsSupported =>
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            true;
#elif UNITY_WEBGL && !UNITY_EDITOR
            webTilesActive;
#else
            false;
#endif
        public bool BackdropEnabled { get; private set; }
        public bool HasToken { get; private set; }
        /// <summary>True once Google tiles for the current origin have loaded and been ground-aligned.</summary>
        public bool TilesReady { get; private set; }
        /// <summary>True after Google tiles failed to load (bad token, no network, quota); sticky for the session.</summary>
        public bool TilesUnavailable { get; private set; }
        public CityViewMode CityView => ResolveCityView(IsSupported, BackdropEnabled, UseGooglePhotorealistic3DTiles, TilesUnavailable, TilesReady);
        public bool TilesArePrimary => CityView == CityViewMode.PhotorealisticTiles;
        /// <summary>Raised whenever <see cref="CityView"/> may have changed.</summary>
        public event Action<CityViewMode> CityViewChanged;

        /// <summary>Marks the current origin's tiles as loaded. Ignored once tiles are unavailable.</summary>
        public void MarkTilesReady()
        {
            if (TilesUnavailable || TilesReady) return;
            TilesReady = true;
            CityViewChanged?.Invoke(CityView);
        }

        /// <summary>Switches to the procedural fallback for the rest of the session. Never logs secrets.</summary>
        public void ReportTilesUnavailable(string reason)
        {
            if (TilesUnavailable) return;
            TilesUnavailable = true;
            TilesReady = false;
            UseGooglePhotorealistic3DTiles = false;
            Debug.LogWarning("Google Photorealistic 3D Tiles unavailable (" + reason + "); showing the procedural city.");
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            fallbackActivated = true;
            alignTask = null;
            if (googlePhotorealisticTileset != null) googlePhotorealisticTileset.gameObject.SetActive(false);
            EnsureLegacyTilesets(activeToken);
            SetBackdropEnabled(BackdropEnabled);
#endif
            CityViewChanged?.Invoke(CityView);
        }
        /// <summary>
        /// WebGL: called by the page (SendMessage) with "ready:&lt;groundHeight&gt;" once the CesiumJS tiles streamed in and
        /// the ground at the origin was sampled, or "unavailable:&lt;reason&gt;". Malformed payloads are ignored.
        /// </summary>
        public void WebTilesStatus(string payload)
        {
            if (!WebTilesBridge.TryParseStatus(payload, out bool ready, out double ground, out string reason)) return;
            if (ready)
            {
                if (!webTilesActive) return;
                OriginHeight = ground;
                MarkTilesReady();
            }
            else ReportTilesUnavailable(reason);
        }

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
#if UNITY_WEBGL && !UNITY_EDITOR
            OriginLatitude = latitude;
            OriginLongitude = longitude;
            OriginHeight = ellipsoidalHeight;
            HasToken = enableStreaming && WebTilesBridge.Available;
            webTilesActive = HasToken;
            BackdropEnabled = HasToken;
            if (HasToken) WebTilesBridge.Begin(latitude, longitude, gameObject.name);
            return;
#elif !WORLD_SIM_CESIUM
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
            // Batch runs (tests) stay offline unless a frame capture opts in: a locked Mac stops
            // the GUI editor's loop, so scripts/capture_tiles_frames.py captures in batch mode.
            bool batchAllowed = !Application.isBatchMode || Environment.GetEnvironmentVariable("WORLD_SIM_STREAM_TILES_IN_BATCH") == "1";
            bool stream = enableStreaming && HasToken && batchAllowed;

            if (stream) EnsureTilesets(token);
            SetBackdropEnabled(stream);
#endif
        }

        public void SetOrigin(double latitude, double longitude, double ellipsoidalHeight)
        {
            RestoreOriginGround();
            bool newCity = SurfaceDistanceMeters(OriginLatitude, OriginLongitude, latitude, longitude) > OriginResetDistanceMeters;
            // Same city with tiles already aligned: keep the sampled ground height.
            if (!newCity && TilesReady) ellipsoidalHeight = OriginHeight;
            if (newCity && TilesReady)
            {
                TilesReady = false;
                CityViewChanged?.Invoke(CityView);
            }
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            if (newCity) { alignTask = null; alignFailures = 0; }
#endif
            OriginLatitude = latitude;
            OriginLongitude = longitude;
            OriginHeight = ellipsoidalHeight;
#if UNITY_WEBGL && !UNITY_EDITOR
            if (newCity && webTilesActive && !TilesUnavailable) WebTilesBridge.Begin(latitude, longitude, gameObject.name);
#endif
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            EnsureRoot();
            georeference.latitude = latitude;
            georeference.longitude = longitude;
            georeference.height = ellipsoidalHeight;
#endif
        }

        /// <summary>
        /// Street camera: the origin height can be a rooftop, so sample the tiles under the followed
        /// resident and move the georeference there; local y = 0 then sits on the street they stand on.
        /// Never changes whether the tiles are primary: a failed sample keeps the origin ground.
        /// </summary>
        public void AlignGroundNear(double eastM, double northM)
        {
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            if (!TilesReady || georeference == null || googlePhotorealisticTileset == null || streetTask != null) return;
            if (StreetAlignFailureIsFinal(streetFailures)) return;
            if (!StreetRealignNeeded(StreetGroundAligned, streetLastEast, streetLastNorth, eastM, northM)) return;
            double3 ecef = georeference.TransformUnityPositionToEarthCenteredEarthFixed(new double3(eastM, 0.0, northM));
            double3 llh = georeference.ellipsoid.CenteredFixedToLongitudeLatitudeHeight(ecef);
            streetTaskEast = eastM;
            streetTaskNorth = northM;
            streetTask = googlePhotorealisticTileset.SampleHeightMostDetailed(new double3(llh.x, llh.y, OriginHeight));
#endif
        }

        /// <summary>Overview camera: put local y = 0 back on the origin ground.</summary>
        public void RestoreOriginGround()
        {
#if WORLD_SIM_CESIUM && (!UNITY_WEBGL || UNITY_EDITOR)
            streetTask = null;
            streetFailures = 0;
            if (StreetGroundAligned && georeference != null) georeference.height = OriginHeight;
            streetTargetHeight = OriginHeight;
#endif
            StreetGroundAligned = false;
        }

        public void SetBackdropEnabled(bool enabled)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            bool webWasPrimary = TilesArePrimary;
            BackdropEnabled = enabled && webTilesActive;
            if (webWasPrimary != TilesArePrimary) CityViewChanged?.Invoke(CityView);
#elif !WORLD_SIM_CESIUM
            BackdropEnabled = false;
#else
            bool wasPrimary = TilesArePrimary;
            BackdropEnabled = enabled;
            if (wasPrimary != TilesArePrimary) CityViewChanged?.Invoke(CityView);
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
            ReportTilesUnavailable("HTTP " + details.httpStatusCode);
        }

        /// <summary>
        /// Watches the Google tileset: once the first view has streamed, samples the real ground
        /// height at the origin and moves the georeference there so local y = 0 sits on the
        /// photoreal street (residents and labels stand on it), then marks the tiles ready.
        /// </summary>
        void StepStreetAlign()
        {
            if (georeference == null) return;
            if (streetTask != null && streetTask.IsCompleted)
            {
                var task = streetTask;
                streetTask = null;
                bool ok = !task.IsFaulted && !task.IsCanceled && task.Result != null && task.Result.sampleSuccess != null
                    && task.Result.sampleSuccess.Length > 0 && task.Result.sampleSuccess[0]
                    && StreetGroundPlausible(task.Result.longitudeLatitudeHeightPositions[0].z, OriginHeight);
                if (ok)
                {
                    streetTargetHeight = task.Result.longitudeLatitudeHeightPositions[0].z;
                    streetLastEast = streetTaskEast;
                    streetLastNorth = streetTaskNorth;
                    StreetGroundAligned = true;
                    streetFailures = 0;
                }
                else streetFailures++;
            }
            if (StreetGroundAligned) georeference.height = GlideHeight(georeference.height, streetTargetHeight, Time.unscaledDeltaTime);
        }

        void Update()
        {
            StepStreetAlign();
            if (TilesReady || fallbackActivated || !BackdropEnabled || googlePhotorealisticTileset == null) return;
            if (!googlePhotorealisticTileset.isActiveAndEnabled) return;
            if (alignTask == null)
            {
                if (googlePhotorealisticTileset.transform.childCount == 0) return;
                if (googlePhotorealisticTileset.ComputeLoadProgress() < 100f) return;
                alignTask = googlePhotorealisticTileset.SampleHeightMostDetailed(new double3(OriginLongitude, OriginLatitude, OriginHeight));
                return;
            }
            if (!alignTask.IsCompleted) return;
            var task = alignTask;
            alignTask = null;
            bool aligned = !task.IsFaulted && !task.IsCanceled && task.Result != null && task.Result.sampleSuccess != null
                && task.Result.sampleSuccess.Length > 0 && task.Result.sampleSuccess[0];
            if (!aligned)
            {
                // Never show unaligned tiles: residents would float or sink. Retry, then fall back.
                alignFailures++;
                if (AlignFailureIsFinal(alignFailures)) ReportTilesUnavailable("ground height unavailable");
                return;
            }
            double ground = task.Result.longitudeLatitudeHeightPositions[0].z;
            OriginHeight = ground;
            if (georeference != null) georeference.height = ground;
            alignFailures = 0;
            MarkTilesReady();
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
