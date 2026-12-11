using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders the 10-body Keplerian <see cref="NativeSolar"/> system using
    /// logarithmic heliocentric distance scaling and fixed instanced buffers (zero GC per frame).
    /// </summary>
    public sealed class SolarSystemView : IDisposable
    {
        const int MaxBodies = 16;

        NativeSolar solar;
        readonly CelestialBody[] bodies = new CelestialBody[MaxBodies];
        readonly SolarEvent[] events = new SolarEvent[16];
        readonly Matrix4x4[] bodyMatrices = new Matrix4x4[MaxBodies];
        float dayAccumulator;

        public bool Active => solar != null;
        public SolarSummary LastSummary { get; private set; }
        public int BodyCount { get; private set; }
        public int EventCount { get; private set; }
        public uint SelectedBodyId { get; private set; } = 3; // Default Earth

        public CelestialBody GetBody(int index) => bodies[index];
        public SolarEvent GetEvent(int index) => events[index];

        public string SelectedBodyName
        {
            get
            {
                for (int i = 0; i < BodyCount; i++)
                    if (bodies[i].Id == SelectedBodyId) return bodies[i].NameText();
                return BodyCount > 0 ? bodies[0].NameText() : "";
            }
        }

        public CelestialBody SelectedBody
        {
            get
            {
                for (int i = 0; i < BodyCount; i++)
                    if (bodies[i].Id == SelectedBodyId) return bodies[i];
                return BodyCount > 0 ? bodies[0] : default;
            }
        }

        public void Load(ulong seed, long startTimeUs)
        {
            solar?.Dispose();
            solar = NativeSolar.Create(seed, startTimeUs);
            SelectedBodyId = 3;
            dayAccumulator = 0f;
            RefreshBuffers();
        }

        public void Unload()
        {
            solar?.Dispose();
            solar = null;
            BodyCount = 0;
            EventCount = 0;
            SelectedBodyId = 3;
            dayAccumulator = 0f;
        }

        public uint CycleSelectedBody()
        {
            if (solar == null || BodyCount <= 0) return 0;
            int idx = 0;
            for (int i = 0; i < BodyCount; i++)
            {
                if (bodies[i].Id == SelectedBodyId) { idx = (i + 1) % BodyCount; break; }
            }
            SelectedBodyId = bodies[idx].Id;
            return SelectedBodyId;
        }

        public void StepDays(uint days)
        {
            if (solar == null || days == 0) return;
            solar.StepDays(days);
            RefreshBuffers();
        }

        public ulong ApplyIntervention(uint kind, int param)
        {
            if (solar == null) return 0;
            ulong seq = solar.Apply(kind, SelectedBodyId, param);
            RefreshBuffers();
            return seq;
        }

        public void TickAndDraw(uint scale, float dt, Bounds drawBounds, Mesh sphereMesh, Material bodyMat)
        {
            if (solar == null) return;
            if (scale > 0)
            {
                dayAccumulator += dt * scale * 0.5f;
                uint days = (uint)Mathf.FloorToInt(dayAccumulator);
                if (days > 0)
                {
                    dayAccumulator -= days;
                    solar.StepDays(Math.Min(days, 365u));
                    RefreshBuffers();
                }
            }
            if (BodyCount > 0 && sphereMesh != null && bodyMat != null)
            {
                var p = new RenderParams(bodyMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, sphereMesh, 0, bodyMatrices, BodyCount);
            }
        }

        void RefreshBuffers()
        {
            LastSummary = solar.Summary();
            BodyCount = solar.FillBodies(bodies);
            EventCount = solar.FillEvents(0, events);
            CelestialBody earth = default;
            Vector3 earthPos = Vector3.zero;
            for (int i = 0; i < BodyCount; i++)
            {
                if (bodies[i].Id == 3)
                {
                    earth = bodies[i];
                    float eDist = (float)earth.DistanceSunAu;
                    if (eDist > 1e-6f)
                    {
                        Vector3 dir = new Vector3((float)earth.XAu, (float)earth.ZAu, (float)earth.YAu).normalized;
                        earthPos = dir * (8f + 16f * Mathf.Log10(1f + eDist * 4f));
                    }
                    break;
                }
            }
            for (int i = 0; i < BodyCount; i++)
            {
                var b = bodies[i];
                Vector3 pos = Vector3.zero;
                float distAu = (float)b.DistanceSunAu;
                if (b.Id == 4)
                {
                    Vector3 geoDir = new Vector3((float)(b.XAu - earth.XAu), (float)(b.ZAu - earth.ZAu), (float)(b.YAu - earth.YAu));
                    pos = earthPos + (geoDir.sqrMagnitude > 1e-12f ? geoDir.normalized : Vector3.right) * 3.8f;
                }
                else if (b.Id != 0 && distAu > 1e-6f)
                {
                    Vector3 dir = new Vector3((float)b.XAu, (float)b.ZAu, (float)b.YAu).normalized;
                    float scaledDist = 8f + 16f * Mathf.Log10(1f + distAu * 4f);
                    pos = dir * scaledDist;
                }
                float visualScale = b.Id == 0 ? 7f : b.Id == 4 ? 1.1f : Mathf.Clamp(Mathf.Log10((float)b.RadiusKm) * 0.9f, 1.4f, 4.5f);
                bodyMatrices[i] = Matrix4x4.TRS(pos, Quaternion.identity, Vector3.one * visualScale);
            }
        }

        public void Dispose()
        {
            Unload();
        }
    }
}
