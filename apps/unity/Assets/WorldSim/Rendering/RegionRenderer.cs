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
        readonly RegionGoal[] goals = new RegionGoal[8];
        readonly RegionEvent[] events = new RegionEvent[16];
        readonly Matrix4x4[] buildingMatrices = new Matrix4x4[BatchSize];
        readonly Matrix4x4[] agentMatrices = new Matrix4x4[BatchSize];
        int buildingCount;
        int agentCount;
        float stepAccumulator;

        public bool Active => region != null;
        public string ActiveCityName { get; private set; } = "";
        public RegionSummary LastSummary { get; private set; }
        public RegionSocietyStats LastSocietyStats { get; private set; }
        public int GoalCount { get; private set; }
        public int EventCount { get; private set; }
        public ulong PrimaryBuildingId { get; private set; }
        public ulong SelectedBuildingId { get; set; }

        public RegionGoal GetGoal(int index) => goals[index];
        public RegionEvent GetEvent(int index) => events[index];

        public bool TryPickBuilding(Ray ray, out ulong sourceId)
        {
            sourceId = 0;
            if (region == null || buildingCount <= 0) return false;
            float bestDist = float.MaxValue;
            int bLim = Math.Min(buildingCount, BatchSize);
            for (int i = 0; i < bLim; i++)
            {
                var b = buildings[i];
                float h = Mathf.Max(3f, b.HeightM);
                var bounds = new Bounds(new Vector3(b.EastM, h * 0.5f, b.NorthM), new Vector3(16f, h, 14f));
                if (bounds.IntersectRay(ray, out float dist) && dist < bestDist)
                {
                    bestDist = dist;
                    sourceId = b.SourceId;
                }
            }
            return sourceId != 0;
        }

        public ulong CycleTargetBuilding()
        {
            if (region == null || buildingCount <= 0) return 0;
            int bLim = Math.Min(buildingCount, BatchSize);
            int currentIdx = -1;
            ulong current = SelectedBuildingId != 0 ? SelectedBuildingId : PrimaryBuildingId;
            for (int i = 0; i < bLim; i++)
            {
                if (buildings[i].SourceId == current) { currentIdx = i; break; }
            }
            int nextIdx = (currentIdx + 1) % bLim;
            SelectedBuildingId = buildings[nextIdx].SourceId;
            return SelectedBuildingId;
        }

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
            SelectedBuildingId = 0;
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
            GoalCount = 0;
            EventCount = 0;
            PrimaryBuildingId = 0;
            SelectedBuildingId = 0;
            stepAccumulator = 0f;
        }

        public void SetCamera(double eastM, double northM, double l1RadiusM)
        {
            if (region == null) return;
            region.SetCamera(eastM, northM, l1RadiusM);
            LastSummary = region.Summary();
        }

        public ulong ApplyStorm(uint durationTicks) => ApplyIntervention(1, 0, durationTicks);

        public ulong ApplyIntervention(uint kind, ulong targetBuilding, uint durationTicks)
        {
            if (region == null) return 0;
            ulong fallback = SelectedBuildingId != 0 ? SelectedBuildingId : PrimaryBuildingId;
            ulong target = targetBuilding != 0 || kind == 1 ? targetBuilding : fallback;
            ulong seq = region.Apply(kind, target, durationTicks);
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
            LastSocietyStats = region.SocietyStats();
            GoalCount = region.FillGoals(goals);
            EventCount = region.FillEvents(0, events);
            buildingCount = region.FillBuildings(buildings);
            agentCount = region.FillAgents(agents);

            PrimaryBuildingId = buildingCount > 0 ? buildings[0].SourceId : 0;
            int bLim = Math.Min(buildingCount, BatchSize);
            for (int i = 0; i < bLim; i++)
            {
                var b = buildings[i];
                if (b.ResidentialUnits > 0)
                {
                    PrimaryBuildingId = b.SourceId;
                    break;
                }
            }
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
