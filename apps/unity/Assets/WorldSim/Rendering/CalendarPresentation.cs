using System;
using System.Globalization;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>Presents a core calendar/sky record; owns neither a clock nor a solar calculation.</summary>
    public sealed class CalendarPresentation
    {
        readonly Light light;
        Camera cachedCamera;
        CalendarSky last;
        bool hasLabel;
        public string Text { get; private set; } = "";
        public CalendarPresentation(Light directionalLight)
        {
            if (directionalLight == null || directionalLight.type != LightType.Directional)
                throw new ArgumentException("Calendar presentation needs the scene's directional light.");
            light = directionalLight;
        }
        public void Apply(CalendarSky sky)
        {
            light.enabled = sky.Supported && sky.ElevationDegrees > 0;
            if (light.enabled) light.transform.rotation = Quaternion.LookRotation(-sky.TowardSun, Vector3.up);
            if (sky.Supported)
            {
                float elev = (float)sky.ElevationDegrees;
                float day = Mathf.Clamp01(elev / 35f);
                float twilight = Mathf.Clamp01((elev + 6f) / 14f);
                float golden = Mathf.Clamp01(1f - Mathf.Abs(elev - 6f) / 14f) * twilight;

                Color goldenSun = new Color(1f, 0.72f, 0.44f);
                Color crispDaySun = new Color(1f, 0.96f, 0.90f);
                light.color = Color.Lerp(goldenSun, crispDaySun, day);
                light.intensity = Mathf.Lerp(0.15f, 1.35f, day);

                Color nightSky = new Color(0.05f, 0.08f, 0.14f);
                Color duskSky = new Color(0.48f, 0.42f, 0.52f);
                Color daySky = new Color(0.48f, 0.66f, 0.86f);
                Color skyColor = Color.Lerp(Color.Lerp(nightSky, duskSky, twilight), daySky, day);
                skyColor = Color.Lerp(skyColor, new Color(0.76f, 0.54f, 0.44f), golden * 0.45f);

                Color nightEquator = new Color(0.08f, 0.10f, 0.16f);
                Color duskEquator = new Color(0.62f, 0.48f, 0.42f);
                Color dayEquator = new Color(0.68f, 0.74f, 0.80f);
                Color equatorColor = Color.Lerp(Color.Lerp(nightEquator, duskEquator, twilight), dayEquator, day);

                Color nightGround = new Color(0.04f, 0.05f, 0.07f);
                Color dayGround = new Color(0.26f, 0.25f, 0.23f);
                Color groundColor = Color.Lerp(nightGround, dayGround, twilight * 0.6f + day * 0.4f);

                RenderSettings.ambientMode = AmbientMode.Trilight;
                RenderSettings.ambientSkyColor = skyColor;
                RenderSettings.ambientEquatorColor = equatorColor;
                RenderSettings.ambientGroundColor = groundColor;

                if (cachedCamera == null) cachedCamera = Camera.main;
                if (cachedCamera != null)
                {
                    cachedCamera.clearFlags = CameraClearFlags.SolidColor;
                    cachedCamera.backgroundColor = skyColor;
                }

                RenderSettings.fog = true;
                RenderSettings.fogMode = FogMode.Linear;
                RenderSettings.fogStartDistance = 450f;
                RenderSettings.fogEndDistance = 1400f;
                RenderSettings.fogColor = equatorColor;
            }
            // UTC labels distinguish leap seconds and every integer-range boundary;
            // do not use a rounded float or an overflowing second-start subtraction.
            if (hasLabel && last.UtcYear == sky.UtcYear && last.UtcMonth == sky.UtcMonth && last.UtcDay == sky.UtcDay &&
                last.UtcHour == sky.UtcHour && last.UtcMinute == sky.UtcMinute && last.UtcSecond == sky.UtcSecond && last.ScaleTag == sky.ScaleTag)
                return;
            last = sky; hasLabel = true;
            string speed = sky.ScaleTag == 0 ? "Paused" : sky.ScaleTag.ToString(CultureInfo.InvariantCulture) + "×";
            string utc = FormattableString.Invariant($"UTC {sky.UtcYear:D4}-{sky.UtcMonth:D2}-{sky.UtcDay:D2} {sky.UtcHour:D2}:{sky.UtcMinute:D2}:{sky.UtcSecond:D2}");
            string local = sky.Supported
                ? FormattableString.Invariant($"NY {sky.LocalYear:D4}-{sky.LocalMonth:D2}-{sky.LocalDay:D2} {sky.LocalHour:D2}:{sky.LocalMinute:D2}:{sky.LocalSecond:D2} UTC-{Math.Abs(sky.UtcOffsetSeconds) / 3600:D2}:00")
                : "NY / sun unavailable for this date";
            Text = utc + "\n" + local + "   " + speed;
        }
    }
}
