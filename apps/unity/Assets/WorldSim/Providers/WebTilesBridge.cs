using System;
using System.Globalization;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif
using UnityEngine;

namespace WorldSim.Providers
{
    /// <summary>
    /// Course Correction Step 3: the browser build cannot run Cesium for Unity, so the page runs CesiumJS in an
    /// isolated iframe behind a transparent Unity canvas. This class is Unity's whole side of that contract:
    /// camera pose out, ready/unavailable in. It is a no-op everywhere except the WebGL player. The ion token
    /// is read by the page itself and never reaches C#.
    /// </summary>
    public static class WebTilesBridge
    {
        /// <summary>Street camera used once tiles are primary: close enough that residents are visible on the photoreal street.</summary>
        public const float StreetDistanceMeters = 70f;
        public const float StreetPitchDegrees = 28f;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern int WorldSimTilesAvailable();
        [DllImport("__Internal")] static extern void WorldSimTilesBegin(double lat, double lon, string receiver);
        [DllImport("__Internal")] static extern void WorldSimTilesPose(float px, float py, float pz, float fx, float fy, float fz, float ux, float uy, float uz, float fov, float aspect, int visible);
        [DllImport("__Internal")] static extern void WorldSimTilesTransparentClear(int enable);
        public static bool Available => WorldSimTilesAvailable() != 0;
        public static void Begin(double lat, double lon, string receiver) => WorldSimTilesBegin(lat, lon, receiver);
        public static void SendPose(Camera camera, bool visible)
        {
            Transform t = camera.transform;
            Vector3 p = t.position, f = t.forward, u = t.up;
            WorldSimTilesPose(p.x, p.y, p.z, f.x, f.y, f.z, u.x, u.y, u.z, camera.fieldOfView, camera.aspect, visible ? 1 : 0);
        }
        public static void SetTransparentClear(bool enable) => WorldSimTilesTransparentClear(enable ? 1 : 0);
#else
        public static bool Available => false;
        public static void Begin(double lat, double lon, string receiver) { }
        public static void SendPose(Camera camera, bool visible) { }
        public static void SetTransparentClear(bool enable) { }
#endif

        /// <summary>
        /// Parses a page status: "ready:&lt;groundHeight&gt;[:lat:lon]" or "unavailable:&lt;reason&gt;". Anything else, or a
        /// non-finite height, is rejected so a malformed message can never mark tiles ready.
        /// </summary>
        public static bool TryParseStatus(string payload, out bool ready, out double groundHeight, out string reason)
        {
            ready = false; groundHeight = 0; reason = null;
            if (string.IsNullOrEmpty(payload)) return false;
            string[] parts = payload.Split(':');
            if (parts[0] == "unavailable" && parts.Length >= 2)
            {
                reason = parts[1].Length == 0 ? "unknown" : parts[1];
                return true;
            }
            if (parts[0] == "ready" && parts.Length >= 2
                && double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out groundHeight)
                && !double.IsNaN(groundHeight) && !double.IsInfinity(groundHeight))
            {
                ready = true;
                return true;
            }
            return false;
        }

        /// <summary>The street-level orbit pose over the origin when tiles become primary (target, distance, pitch).</summary>
        public static void StreetView(Vector3 target, out Vector3 viewTarget, out float distance, out float pitch)
        {
            viewTarget = new Vector3(target.x, 1.2f, target.z);
            distance = StreetDistanceMeters;
            pitch = StreetPitchDegrees;
        }
    }
}
