using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders the 10-body Keplerian <see cref="NativeSolar"/> system with
    /// starfield, orbital rings, distinct planet materials, Saturn's ring, and Moon offset (zero GC per frame).
    /// </summary>
    public sealed class SolarSystemView : IDisposable
    {
        const int MaxBodies = 16;

        NativeSolar solar;
        readonly CelestialBody[] bodies = new CelestialBody[MaxBodies];
        readonly SolarEvent[] events = new SolarEvent[16];
        readonly Matrix4x4[][] singleBodyMatrices =
        {
            new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1],
            new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1], new Matrix4x4[1],
        };
        readonly Matrix4x4[] orbitRingMatrices = new Matrix4x4[8];
        readonly Matrix4x4[] saturnRingMatrix = new Matrix4x4[1];
        readonly Vector3[] bodyPositions = new Vector3[MaxBodies];
        readonly float[] bodyScales = new float[MaxBodies];
        readonly Matrix4x4[] selectedRingMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] pulseRingMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] sunHaloMatrix = { Matrix4x4.TRS(Vector3.zero, Quaternion.identity, Vector3.one * 10.5f) };
        float pulseTimer;
        Vector3 pulseOrigin;
        float dayAccumulator;

        public bool Active => solar != null;
        public SolarSummary LastSummary { get; private set; }
        public int BodyCount { get; private set; }
        public int EventCount { get; private set; }
        public uint SelectedBodyId { get; private set; } = 3; // Default Earth

        public CelestialBody GetBody(int index) => bodies[index];
        public SolarEvent GetEvent(int index) => events[index];
        public Vector3 GetBodyWorldPosition(int index) => bodyPositions[index];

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
            pulseTimer = 0f;
            dayAccumulator = 0f;
        }

        public bool TryPickBody(Ray ray, out CelestialBody picked)
        {
            picked = default;
            if (solar == null || BodyCount <= 0) return false;
            float bestDist = float.MaxValue;
            int bestIdx = -1;
            int count = Math.Min(BodyCount, singleBodyMatrices.Length);
            for (int i = 0; i < count; i++)
            {
                float sz = Mathf.Max(bodyScales[i] * 1.4f, 4.5f);
                var bounds = new Bounds(bodyPositions[i], Vector3.one * sz);
                if (bounds.IntersectRay(ray, out float dist) && dist < bestDist)
                {
                    bestDist = dist;
                    bestIdx = i;
                }
            }
            if (bestIdx < 0) return false;
            picked = bodies[bestIdx];
            SelectedBodyId = picked.Id;
            return true;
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
            pulseOrigin = GetSelectedPosition();
            pulseTimer = 1.2f;
            return seq;
        }

        Vector3 GetSelectedPosition()
        {
            int count = Math.Min(BodyCount, singleBodyMatrices.Length);
            for (int i = 0; i < count; i++)
                if (bodies[i].Id == SelectedBodyId) return bodyPositions[i];
            return Vector3.zero;
        }

        public void TickAndDraw(
            uint scale, float dt, Bounds drawBounds,
            Mesh sphereMesh, Material[] bodyMats,
            Mesh orbitRingMesh, Material orbitMat,
            Mesh saturnRingMesh, Material saturnRingMat,
            Mesh starMesh, Material starMat, Matrix4x4[] starMatrices,
            Material highlightMat = null, Material sunHaloMat = null)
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
            if (starMesh != null && starMat != null && starMatrices != null && starMatrices.Length > 0)
            {
                var sp = new RenderParams(starMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(sp, starMesh, 0, starMatrices, starMatrices.Length);
            }
            if (orbitRingMesh != null && orbitMat != null)
            {
                var op = new RenderParams(orbitMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(op, orbitRingMesh, 0, orbitRingMatrices, orbitRingMatrices.Length);
            }
            if (sphereMesh != null && bodyMats != null && bodyMats.Length > 0)
            {
                int count = Math.Min(BodyCount, singleBodyMatrices.Length);
                for (int i = 0; i < count; i++)
                {
                    Material mat = bodyMats[Math.Min(i, bodyMats.Length - 1)];
                    if (mat == null) continue;
                    var p = new RenderParams(mat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(p, sphereMesh, 0, singleBodyMatrices[i], 1);
                }
            }
            if (sphereMesh != null && sunHaloMat != null)
            {
                var hp = new RenderParams(sunHaloMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(hp, sphereMesh, 0, sunHaloMatrix, 1);
            }
            if (saturnRingMesh != null && saturnRingMat != null && BodyCount > 7)
            {
                var rp = new RenderParams(saturnRingMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(rp, saturnRingMesh, 0, saturnRingMatrix, 1);
            }
            if (orbitRingMesh != null)
            {
                Material ringMat = highlightMat != null ? highlightMat : saturnRingMat;
                if (ringMat != null)
                {
                    int count = Math.Min(BodyCount, singleBodyMatrices.Length);
                    for (int i = 0; i < count; i++)
                    {
                        if (bodies[i].Id == SelectedBodyId)
                        {
                            float r = bodyScales[i] * 0.9f + 1.2f;
                            selectedRingMatrix[0] = Matrix4x4.TRS(bodyPositions[i], Quaternion.identity, new Vector3(r, 1f, r));
                            var srp = new RenderParams(ringMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                            Graphics.RenderMeshInstanced(srp, orbitRingMesh, 0, selectedRingMatrix, 1);
                            break;
                        }
                    }
                    if (pulseTimer > 0f)
                    {
                        pulseTimer = Mathf.Max(0f, pulseTimer - dt);
                        float pr = (1.2f - pulseTimer) * 14f + 3f;
                        pulseRingMatrix[0] = Matrix4x4.TRS(pulseOrigin, Quaternion.identity, new Vector3(pr, 1f, pr));
                        var prp = new RenderParams(ringMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                        Graphics.RenderMeshInstanced(prp, orbitRingMesh, 0, pulseRingMatrix, 1);
                    }
                }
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
            int ringIdx = 0;
            for (int i = 0; i < BodyCount && i < singleBodyMatrices.Length; i++)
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
                    if (ringIdx < orbitRingMatrices.Length)
                    {
                        orbitRingMatrices[ringIdx++] = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, new Vector3(scaledDist, 1f, scaledDist));
                    }
                }
                float visualScale = b.Id == 0 ? 7f : b.Id == 4 ? 1.1f : Mathf.Clamp(Mathf.Log10((float)b.RadiusKm) * 0.9f, 1.4f, 4.5f);
                bodyPositions[i] = pos;
                bodyScales[i] = visualScale;
                singleBodyMatrices[i][0] = Matrix4x4.TRS(pos, Quaternion.identity, Vector3.one * visualScale);
                if (b.Id == 7)
                {
                    saturnRingMatrix[0] = Matrix4x4.TRS(pos, Quaternion.Euler(24f, 0f, 14f), Vector3.one * (visualScale * 1.15f));
                }
            }
        }

        public void Dispose()
        {
            Unload();
        }
    }
}
