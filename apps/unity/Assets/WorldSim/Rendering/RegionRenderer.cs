using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders any global <see cref="NativeRegion"/> using fixed instanced buffers
    /// (zero per-frame GC allocations once loaded).
    /// </summary>
    public sealed class RegionRenderer : IDisposable
    {
        const int MaxBuildings = 256;
        const int MaxAgents = 1024;
        const int BatchSize = 1023;

        NativeRegion region;
        readonly RegionBuilding[] buildings = new RegionBuilding[MaxBuildings];
        readonly RegionAgent[] agents = new RegionAgent[MaxAgents];
        readonly Matrix4x4[] buildingMatrices = new Matrix4x4[BatchSize];
        readonly Matrix4x4[] agentMatrices = new Matrix4x4[BatchSize];
        int buildingCount;
        int agentCount;
        float stepAccumulator;

        public bool Active => region != null;
        public string ActiveCityName { get; private set; } = "";
        public RegionSummary LastSummary { get; private set; }

        public bool LoadCity(string resourceName, string displayName, ulong seed, long startTimeUs)
        {
            var asset = Resources.Load<TextAsset>("Regions/" + resourceName);
            if (asset == null)
            {
                Debug.LogWarning("Missing region resource: Regions/" + resourceName);
                return false;
            }
            var next = NativeRegion.Create(asset.text, seed, startTimeUs);
            region?.Dispose();
            region = next;
            ActiveCityName = displayName;
            stepAccumulator = 0f;
            RefreshBuffers();
            return true;
        }

        public void Unload()
        {
            region?.Dispose();
            region = null;
            ActiveCityName = "";
            buildingCount = 0;
            agentCount = 0;
            stepAccumulator = 0f;
        }

        public void SetCamera(double eastM, double northM, double l1RadiusM)
        {
            if (region == null) return;
            region.SetCamera(eastM, northM, l1RadiusM);
            LastSummary = region.Summary();
        }

        public ulong ApplyStorm(uint durationTicks)
        {
            if (region == null) return 0;
            ulong seq = region.Apply(1, 0, durationTicks);
            RefreshBuffers();
            return seq;
        }

        public void TickAndDraw(uint scale, float dt, Bounds drawBounds, Mesh buildingMesh, Material buildingMat, Mesh personMesh, Material personMat)
        {
            if (region == null) return;
            if (scale > 0)
            {
                stepAccumulator += dt * scale * 0.25f;
                uint steps = (uint)Mathf.FloorToInt(stepAccumulator);
                if (steps > 0)
                {
                    stepAccumulator -= steps;
                    region.Step(Math.Min(steps, 60u));
                    RefreshBuffers();
                }
            }
            if (buildingCount > 0 && buildingMesh != null && buildingMat != null)
            {
                int n = Math.Min(buildingCount, BatchSize);
                var p = new RenderParams(buildingMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                Graphics.RenderMeshInstanced(p, buildingMesh, 0, buildingMatrices, n);
            }
            if (agentCount > 0 && personMesh != null && personMat != null)
            {
                int n = Math.Min(agentCount, BatchSize);
                var p = new RenderParams(personMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, personMesh, 0, agentMatrices, n);
            }
        }

        void RefreshBuffers()
        {
            LastSummary = region.Summary();
            buildingCount = region.FillBuildings(buildings);
            agentCount = region.FillAgents(agents);

            int bLim = Math.Min(buildingCount, BatchSize);
            for (int i = 0; i < bLim; i++)
            {
                var b = buildings[i];
                float h = Mathf.Max(3f, b.HeightM);
                buildingMatrices[i] = Matrix4x4.TRS(new Vector3(b.EastM, h * 0.5f, b.NorthM), Quaternion.identity, new Vector3(16f, h, 14f));
            }
            int aLim = Math.Min(agentCount, BatchSize);
            for (int i = 0; i < aLim; i++)
            {
                var a = agents[i];
                agentMatrices[i] = Matrix4x4.TRS(new Vector3(a.EastM, 0f, a.NorthM), Quaternion.identity, Vector3.one);
            }
        }

        public void Dispose()
        {
            Unload();
        }
    }
}
