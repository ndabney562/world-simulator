using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders L4–L6 <see cref="NativePlanet"/> cities on a 3D Earth sphere
    /// with fixed instanced buffers (zero per-frame GC allocations once loaded).
    /// </summary>
    public sealed class PlanetGlobeView : IDisposable
    {
        public const float GlobeRadius = 40f;
        const int MaxCities = 16;

        NativePlanet planet;
        readonly PlanetCity[] cities = new PlanetCity[MaxCities];
        readonly PlanetEvent[] events = new PlanetEvent[16];
        readonly Matrix4x4[] cityMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] globeMatrix = new Matrix4x4[1];
        float dayAccumulator;

        public bool Active => planet != null;
        public PlanetSummary LastSummary { get; private set; }
        public int CityCount { get; private set; }
        public int EventCount { get; private set; }
        public uint SelectedCityId { get; private set; } = 1;

        public PlanetCity GetCity(int index) => cities[index];
        public PlanetEvent GetEvent(int index) => events[index];

        public string SelectedCityName
        {
            get
            {
                for (int i = 0; i < CityCount; i++)
                    if (cities[i].Id == SelectedCityId) return cities[i].NameText();
                return CityCount > 0 ? cities[0].NameText() : "";
            }
        }

        public void Load(ulong seed, long startTimeUs)
        {
            planet?.Dispose();
            planet = NativePlanet.Create(seed, startTimeUs);
            SelectedCityId = 1;
            dayAccumulator = 0f;
            globeMatrix[0] = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, Vector3.one * (GlobeRadius * 2f));
            RefreshBuffers();
        }

        public void Unload()
        {
            planet?.Dispose();
            planet = null;
            CityCount = 0;
            EventCount = 0;
            SelectedCityId = 1;
            dayAccumulator = 0f;
        }

        public uint CycleSelectedCity()
        {
            if (planet == null || CityCount <= 0) return 0;
            int idx = 0;
            for (int i = 0; i < CityCount; i++)
            {
                if (cities[i].Id == SelectedCityId) { idx = (i + 1) % CityCount; break; }
            }
            SelectedCityId = cities[idx].Id;
            return SelectedCityId;
        }

        public void StepDays(uint days)
        {
            if (planet == null || days == 0) return;
            planet.StepDays(days);
            RefreshBuffers();
        }

        public ulong ApplyIntervention(uint kind, int param)
        {
            if (planet == null) return 0;
            ulong seq = planet.Apply(kind, SelectedCityId, param);
            RefreshBuffers();
            return seq;
        }

        public void TickAndDraw(uint scale, float dt, Bounds drawBounds, Mesh globeMesh, Material globeMat, Mesh markerMesh, Material markerMat)
        {
            if (planet == null) return;
            if (scale > 0)
            {
                dayAccumulator += dt * scale * 0.5f;
                uint days = (uint)Mathf.FloorToInt(dayAccumulator);
                if (days > 0)
                {
                    dayAccumulator -= days;
                    planet.StepDays(Math.Min(days, 365u));
                    RefreshBuffers();
                }
            }
            if (globeMesh != null && globeMat != null)
            {
                var p = new RenderParams(globeMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, globeMesh, 0, globeMatrix, 1);
            }
            if (CityCount > 0 && markerMesh != null && markerMat != null)
            {
                var p = new RenderParams(markerMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, markerMesh, 0, cityMatrices, CityCount);
            }
        }

        void RefreshBuffers()
        {
            LastSummary = planet.Summary();
            CityCount = planet.FillCities(cities);
            EventCount = planet.FillEvents(0, events);
            for (int i = 0; i < CityCount; i++)
            {
                var c = cities[i];
                float lat = (float)(c.LatDeg * Math.PI / 180.0);
                float lon = (float)(c.LonDeg * Math.PI / 180.0);
                float cosLat = Mathf.Cos(lat);
                Vector3 normal = new Vector3(cosLat * Mathf.Sin(lon), Mathf.Sin(lat), cosLat * Mathf.Cos(lon));
                float scale = 1.4f + Mathf.Clamp((float)c.Population / 10_000_000f, 0.2f, 2.2f);
                Quaternion rot = Quaternion.FromToRotation(Vector3.up, normal);
                cityMatrices[i] = Matrix4x4.TRS(normal * (GlobeRadius + scale * 0.5f), rot, new Vector3(1.2f, scale, 1.2f));
            }
        }

        public void Dispose()
        {
            Unload();
        }
    }
}
