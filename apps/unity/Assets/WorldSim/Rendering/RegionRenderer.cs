using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders any global <see cref="NativeRegion"/> using fixed instanced buffers
    /// grouped by building use (zero per-frame GC allocations once loaded).
    /// </summary>
    public sealed class RegionRenderer : IDisposable
    {
        const int MaxBuildings = 256;
        const int MaxAgents = 1024;
        const int BatchSize = 1023;
        const int BucketCount = 4;
        const int TreeCount = 24;
        const int VehicleCount = 8;
        const int MarkingCount = 32;
        const int MaxRooftops = 24;

        NativeRegion region;
        readonly RegionBuilding[] buildings = new RegionBuilding[MaxBuildings];
        readonly RegionAgent[] agents = new RegionAgent[MaxAgents];
        readonly RegionGoal[] goals = new RegionGoal[8];
        readonly RegionEvent[] events = new RegionEvent[16];
        readonly Matrix4x4[][] bucketMatrices =
        {
            new Matrix4x4[MaxBuildings],
            new Matrix4x4[MaxBuildings],
            new Matrix4x4[MaxBuildings],
            new Matrix4x4[MaxBuildings],
        };
        readonly int[] bucketCounts = new int[BucketCount];
        readonly Matrix4x4[] groundMatrix = { Matrix4x4.TRS(new Vector3(0f, -0.25f, 0f), Quaternion.identity, new Vector3(2800f, 0.5f, 2800f)) };
        readonly Matrix4x4[] selectedRingMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] roadMatrices = new Matrix4x4[4];
        readonly Matrix4x4[] roadMarkingMatrices = new Matrix4x4[MarkingCount];
        readonly Matrix4x4[] treeTrunkMatrices = new Matrix4x4[TreeCount];
        readonly Matrix4x4[] treeCanopyMatrices = new Matrix4x4[TreeCount];
        readonly Matrix4x4[] rooftopMatrices = new Matrix4x4[MaxRooftops];
        readonly Matrix4x4[] vehicleBodyMatrices = new Matrix4x4[VehicleCount];
        readonly Matrix4x4[] vehicleCabMatrices = new Matrix4x4[VehicleCount];
        readonly float[] vehicleProgress = new float[VehicleCount];
        readonly Matrix4x4[] agentMatrices = new Matrix4x4[BatchSize];
        int buildingCount;
        int agentCount;
        int rooftopCount;
        float cityMinX, cityMaxX, cityMinZ, cityMaxZ;
        bool sceneryReady;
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
                BuildingFootprint(b, out float w, out float d);
                var bounds = new Bounds(new Vector3(b.EastM, h * 0.5f, b.NorthM), new Vector3(w, h, d));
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
            BuildCityScenery();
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
            rooftopCount = 0;
            sceneryReady = false;
            for (int k = 0; k < BucketCount; k++) bucketCounts[k] = 0;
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

        public void TickAndDraw(
            uint scale, float dt, Bounds drawBounds,
            Mesh buildingMesh, Material[] buildingMats, Material groundMat,
            Mesh personMesh, Material personMat,
            Mesh ringMesh = null, Material highlightMat = null,
            Mesh sphereMesh = null, Material roadMat = null, Material markingMat = null,
            Material treeTrunkMat = null, Material treeCanopyMat = null,
            Material rooftopMat = null, Material vehicleBodyMat = null, Material vehicleCabMat = null)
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
                if (sceneryReady) StepCityVehicles(dt * Mathf.Min(scale, 10f));
            }
            if (buildingMesh != null && groundMat != null)
            {
                var gp = new RenderParams(groundMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = true };
                Graphics.RenderMeshInstanced(gp, buildingMesh, 0, groundMatrix, 1);
            }
            if (sceneryReady && buildingMesh != null)
            {
                if (roadMat != null)
                {
                    var rp = new RenderParams(roadMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = true };
                    Graphics.RenderMeshInstanced(rp, buildingMesh, 0, roadMatrices, roadMatrices.Length);
                }
                if (markingMat != null)
                {
                    var mp = new RenderParams(markingMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(mp, buildingMesh, 0, roadMarkingMatrices, roadMarkingMatrices.Length);
                }
                if (treeTrunkMat != null)
                {
                    var tp = new RenderParams(treeTrunkMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                    Graphics.RenderMeshInstanced(tp, buildingMesh, 0, treeTrunkMatrices, treeTrunkMatrices.Length);
                }
                if (sphereMesh != null && treeCanopyMat != null)
                {
                    var cp = new RenderParams(treeCanopyMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                    Graphics.RenderMeshInstanced(cp, sphereMesh, 0, treeCanopyMatrices, treeCanopyMatrices.Length);
                }
                if (rooftopCount > 0 && rooftopMat != null)
                {
                    var rtp = new RenderParams(rooftopMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                    Graphics.RenderMeshInstanced(rtp, buildingMesh, 0, rooftopMatrices, rooftopCount);
                }
                if (vehicleBodyMat != null && vehicleCabMat != null)
                {
                    var vbp = new RenderParams(vehicleBodyMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                    Graphics.RenderMeshInstanced(vbp, buildingMesh, 0, vehicleBodyMatrices, vehicleBodyMatrices.Length);
                    var vcp = new RenderParams(vehicleCabMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(vcp, buildingMesh, 0, vehicleCabMatrices, vehicleCabMatrices.Length);
                }
            }
            if (buildingMesh != null && buildingMats != null && buildingMats.Length > 0)
            {
                for (int k = 0; k < BucketCount; k++)
                {
                    int n = bucketCounts[k];
                    if (n <= 0) continue;
                    Material mat = buildingMats[Math.Min(k, buildingMats.Length - 1)];
                    if (mat == null) continue;
                    var p = new RenderParams(mat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
                    Graphics.RenderMeshInstanced(p, buildingMesh, 0, bucketMatrices[k], n);
                }
            }
            if (agentCount > 0 && personMesh != null && personMat != null)
            {
                int n = Math.Min(agentCount, BatchSize);
                var p = new RenderParams(personMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.On, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, personMesh, 0, agentMatrices, n);
            }
            if (SelectedBuildingId != 0 && ringMesh != null && highlightMat != null)
            {
                int bLim = Math.Min(buildingCount, BatchSize);
                for (int i = 0; i < bLim; i++)
                {
                    if (buildings[i].SourceId == SelectedBuildingId)
                    {
                        BuildingFootprint(buildings[i], out float w, out float d);
                        float r = Mathf.Max(w, d) * 0.72f + 1.5f;
                        selectedRingMatrix[0] = Matrix4x4.TRS(new Vector3(buildings[i].EastM, 0.25f, buildings[i].NorthM), Quaternion.identity, new Vector3(r, 1f, r));
                        var srp = new RenderParams(highlightMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                        Graphics.RenderMeshInstanced(srp, ringMesh, 0, selectedRingMatrix, 1);
                        break;
                    }
                }
            }
        }

        static void BuildingFootprint(RegionBuilding b, out float width, out float depth)
        {
            uint hash = (uint)(b.SourceId * 2654435761u);
            float baseW = b.UseKind == 1 ? 18f : b.UseKind == 3 ? 20f : 14f;
            width = baseW + (hash % 7);
            depth = baseW - 2f + ((hash >> 4) % 6);
        }

        void RefreshBuffers()
        {
            LastSummary = region.Summary();
            LastSocietyStats = region.SocietyStats();
            GoalCount = region.FillGoals(goals);
            EventCount = region.FillEvents(0, events);
            buildingCount = region.FillBuildings(buildings);
            agentCount = region.FillAgents(agents);

            for (int k = 0; k < BucketCount; k++) bucketCounts[k] = 0;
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
                float h = Mathf.Max(3.5f, b.HeightM);
                BuildingFootprint(b, out float w, out float d);
                int bucket = b.UseKind < BucketCount ? (int)b.UseKind : 3;
                int idx = bucketCounts[bucket];
                if (idx < MaxBuildings)
                {
                    bucketMatrices[bucket][idx] = Matrix4x4.TRS(new Vector3(b.EastM, h * 0.5f, b.NorthM), Quaternion.identity, new Vector3(w, h, d));
                    bucketCounts[bucket] = idx + 1;
                }
            }
            int aLim = Math.Min(agentCount, BatchSize);
            for (int i = 0; i < aLim; i++)
            {
                var a = agents[i];
                agentMatrices[i] = Matrix4x4.TRS(new Vector3(a.EastM, 0f, a.NorthM), Quaternion.identity, Vector3.one);
            }
        }

        void BuildCityScenery()
        {
            sceneryReady = false;
            rooftopCount = 0;
            int bLim = Math.Min(buildingCount, BatchSize);
            if (bLim <= 0) return;

            cityMinX = float.MaxValue; cityMaxX = float.MinValue;
            cityMinZ = float.MaxValue; cityMaxZ = float.MinValue;
            for (int i = 0; i < bLim; i++)
            {
                var b = buildings[i];
                BuildingFootprint(b, out float w, out float d);
                cityMinX = Mathf.Min(cityMinX, b.EastM - w * 0.5f);
                cityMaxX = Mathf.Max(cityMaxX, b.EastM + w * 0.5f);
                cityMinZ = Mathf.Min(cityMinZ, b.NorthM - d * 0.5f);
                cityMaxZ = Mathf.Max(cityMaxZ, b.NorthM + d * 0.5f);
                if (rooftopCount < MaxRooftops && b.HeightM >= 8f)
                {
                    rooftopMatrices[rooftopCount++] = Matrix4x4.TRS(
                        new Vector3(b.EastM, b.HeightM + 0.65f, b.NorthM),
                        Quaternion.identity,
                        new Vector3(2.2f, 1.3f, 1.8f));
                }
            }

            float cx = (cityMinX + cityMaxX) * 0.5f, cz = (cityMinZ + cityMaxZ) * 0.5f;
            float spanX = (cityMaxX - cityMinX) + 34f, spanZ = (cityMaxZ - cityMinZ) + 34f;
            float zN = cityMaxZ + 12f, zS = cityMinZ - 12f, xW = cityMinX - 12f, xE = cityMaxX + 12f;
            roadMatrices[0] = Matrix4x4.TRS(new Vector3(cx, 0.02f, zN), Quaternion.identity, new Vector3(spanX, 0.06f, 10f));
            roadMatrices[1] = Matrix4x4.TRS(new Vector3(cx, 0.02f, zS), Quaternion.identity, new Vector3(spanX, 0.06f, 10f));
            roadMatrices[2] = Matrix4x4.TRS(new Vector3(xW, 0.02f, cz), Quaternion.identity, new Vector3(10f, 0.06f, spanZ));
            roadMatrices[3] = Matrix4x4.TRS(new Vector3(xE, 0.02f, cz), Quaternion.identity, new Vector3(10f, 0.06f, spanZ));

            int mIdx = 0;
            for (int i = 0; i < 8; i++)
            {
                float x = Mathf.Lerp(cityMinX - 6f, cityMaxX + 6f, (i + 0.5f) / 8f);
                roadMarkingMatrices[mIdx++] = Matrix4x4.TRS(new Vector3(x, 0.05f, zN), Quaternion.identity, new Vector3(2.4f, 0.07f, 0.28f));
                roadMarkingMatrices[mIdx++] = Matrix4x4.TRS(new Vector3(x, 0.05f, zS), Quaternion.identity, new Vector3(2.4f, 0.07f, 0.28f));
            }
            for (int i = 0; i < 8; i++)
            {
                float z = Mathf.Lerp(cityMinZ - 6f, cityMaxZ + 6f, (i + 0.5f) / 8f);
                roadMarkingMatrices[mIdx++] = Matrix4x4.TRS(new Vector3(xW, 0.05f, z), Quaternion.identity, new Vector3(0.28f, 0.07f, 2.4f));
                roadMarkingMatrices[mIdx++] = Matrix4x4.TRS(new Vector3(xE, 0.05f, z), Quaternion.identity, new Vector3(0.28f, 0.07f, 2.4f));
            }

            int tIdx = 0;
            for (int i = 0; i < 6; i++)
            {
                float x = Mathf.Lerp(cityMinX - 4f, cityMaxX + 4f, (i + 0.5f) / 6f);
                SetTree(tIdx++, x, cityMaxZ + 5f);
                SetTree(tIdx++, x, cityMinZ - 5f);
            }
            for (int i = 0; i < 6; i++)
            {
                float z = Mathf.Lerp(cityMinZ - 2f, cityMaxZ + 2f, (i + 0.5f) / 6f);
                SetTree(tIdx++, cityMinX - 5f, z);
                SetTree(tIdx++, cityMaxX + 5f, z);
            }

            for (int i = 0; i < VehicleCount; i++) vehicleProgress[i] = i / (float)VehicleCount;
            sceneryReady = true;
            StepCityVehicles(0f);
        }

        void SetTree(int idx, float x, float z)
        {
            float h = 2.8f + (idx % 3) * 0.45f;
            float c = 2.8f + (idx % 2) * 0.5f;
            treeTrunkMatrices[idx] = Matrix4x4.TRS(new Vector3(x, h * 0.5f, z), Quaternion.identity, new Vector3(0.42f, h, 0.42f));
            treeCanopyMatrices[idx] = Matrix4x4.TRS(new Vector3(x, h + c * 0.32f, z), Quaternion.identity, Vector3.one * c);
        }

        void StepCityVehicles(float dt)
        {
            float zN = cityMaxZ + 12f, zS = cityMinZ - 12f, xW = cityMinX - 12f, xE = cityMaxX + 12f;
            float xMin = cityMinX - 14f, xMax = cityMaxX + 14f, zMin = cityMinZ - 14f, zMax = cityMaxZ + 14f;
            for (int i = 0; i < VehicleCount; i++)
            {
                vehicleProgress[i] = Mathf.Repeat(vehicleProgress[i] + dt * (0.04f + (i % 3) * 0.012f), 1f);
                float t = vehicleProgress[i];
                int road = i % 4;
                Vector3 pos;
                Vector3 bodyScale, cabScale;
                if (road == 0) { pos = new Vector3(Mathf.Lerp(xMin, xMax, t), 0.42f, zN - 2.2f); bodyScale = new Vector3(3.2f, 0.75f, 1.6f); cabScale = new Vector3(1.6f, 0.55f, 1.4f); }
                else if (road == 1) { pos = new Vector3(Mathf.Lerp(xMax, xMin, t), 0.42f, zS + 2.2f); bodyScale = new Vector3(3.2f, 0.75f, 1.6f); cabScale = new Vector3(1.6f, 0.55f, 1.4f); }
                else if (road == 2) { pos = new Vector3(xW + 2.2f, 0.42f, Mathf.Lerp(zMin, zMax, t)); bodyScale = new Vector3(1.6f, 0.75f, 3.2f); cabScale = new Vector3(1.4f, 0.55f, 1.6f); }
                else { pos = new Vector3(xE - 2.2f, 0.42f, Mathf.Lerp(zMax, zMin, t)); bodyScale = new Vector3(1.6f, 0.75f, 3.2f); cabScale = new Vector3(1.4f, 0.55f, 1.6f); }
                vehicleBodyMatrices[i] = Matrix4x4.TRS(pos, Quaternion.identity, bodyScale);
                vehicleCabMatrices[i] = Matrix4x4.TRS(new Vector3(pos.x, 0.92f, pos.z), Quaternion.identity, cabScale);
            }
        }

        public void Dispose()
        {
            Unload();
        }
    }
}
