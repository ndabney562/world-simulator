using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Globe-tier visuals for every planet action (ADR 0043): a marker per disaster kind (earthquake shock rings,
    /// hurricane spiral, wildfire embers, flood sheet), a dark scar that stays where a city lost people, refugee
    /// dots travelling the corridor survivors fled along, and a heat shimmer over every city while a global
    /// heatwave lasts. Presentation only: reads the planet's committed events and outbreak rows, never writes.
    /// Fixed arrays, no per-frame allocation (about 150 instances at most).
    /// </summary>
    public sealed class GlobeEffects : IDisposable
    {
        public const int MaxCities = 16;
        public const int MaxFlows = 8;
        public const int DotsPerFlow = 5;
        /// <summary>Days refugees are drawn on the move after they flee.</summary>
        public const ulong FlowDays = 20;
        const int EmbersPerFire = 5, SpiralArms = 6;
        const int RootMemory = 16;

        public struct Flow
        {
            public uint FromCity;
            public uint ToCity;
            public ulong StartDay;
        }

        readonly Flow[] flows = new Flow[MaxFlows];
        public int FlowCount { get; private set; }
        public Flow GetFlow(int i) => flows[i];
        public bool HeatwaveActive { get; private set; }
        /// <summary>Instances submitted by the last draw, for tests.</summary>
        public int DrawnInstances { get; private set; }

        // Recent disaster roots (seq -> struck city) so a refugee event can find where people fled from.
        readonly ulong[] rootSeq = new ulong[RootMemory];
        readonly uint[] rootCity = new uint[RootMemory];
        int rootNext;
        ulong lastSeq;

        readonly Matrix4x4[][] kindMatrices = new Matrix4x4[5][];
        readonly int[] kindCount = new int[5];
        readonly Matrix4x4[] scarMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] refugeeMatrices = new Matrix4x4[MaxFlows * DotsPerFlow];
        readonly Matrix4x4[] heatMatrices = new Matrix4x4[MaxCities];
        int scarCount, refugeeCount, heatCount;
        readonly Material[] kindMat = new Material[5];
        Material scarMat, refugeeMat, heatMat;
        float clock;

        public GlobeEffects()
        {
            for (int k = 1; k < 5; k++) kindMatrices[k] = new Matrix4x4[MaxCities * Math.Max(EmbersPerFire, SpiralArms) + MaxCities];
            kindMat[1] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Globe earthquake", new Color(0.78f, 0.52f, 0.25f, 0.75f), true);
            kindMat[2] = ProceduralSpaceVisuals.CreateUnlitMaterial("Globe hurricane", new Color(0.86f, 0.92f, 1f), true);
            kindMat[3] = ProceduralSpaceVisuals.CreateUnlitMaterial("Globe wildfire", new Color(1f, 0.42f, 0.08f), true);
            kindMat[4] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Globe flood", new Color(0.2f, 0.5f, 1f, 0.6f), true);
            scarMat = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Globe scar", new Color(0.08f, 0.05f, 0.04f, 0.7f), true);
            refugeeMat = ProceduralSpaceVisuals.CreateUnlitMaterial("Globe refugees", new Color(1f, 0.93f, 0.6f), true);
            heatMat = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Globe heat shimmer", new Color(1f, 0.55f, 0.15f, 0.45f), true);
        }

        /// <summary>The newest sequence number taken in (0 before any): the cursor for draining every unseen event.</summary>
        public ulong LastSeq => lastSeq;

        /// <summary>Forgets everything, for a new world.</summary>
        public void Reset()
        {
            FlowCount = 0;
            rootNext = 0;
            lastSeq = 0;
            HeatwaveActive = false;
            Array.Clear(rootSeq, 0, RootMemory);
        }

        /// <summary>
        /// Takes in the newest committed planet events (oldest first; seen sequence numbers are skipped) and drops
        /// refugee flows older than <see cref="FlowDays"/> at <paramref name="nowDay"/>.
        /// </summary>
        public void Ingest(PlanetEvent[] events, int eventCount, ulong nowDay)
        {
            for (int i = 0; i < eventCount && i < events.Length; i++)
            {
                var e = events[i];
                // Seen events are skipped before their kind is decoded, so a steady window allocates nothing.
                if (lastSeq != 0 && e.Seq <= lastSeq) continue;
                IngestOne(e.Seq, e.Day, e.Subject, e.CauseSeq, e.KindText());
            }
            for (int f = FlowCount - 1; f >= 0; f--)
                if (nowDay >= flows[f].StartDay + FlowDays) RemoveFlow(f);
        }

        /// <summary>One event, by its fields (the testable core of <see cref="Ingest"/>); a seen sequence number is ignored.</summary>
        public void IngestOne(ulong seq, ulong day, ulong subject, ulong causeSeq, string kind)
        {
            if (lastSeq != 0 && seq <= lastSeq) return;
            lastSeq = seq;
            switch (kind)
            {
                case "disaster_struck":
                    // The root and its consequence both carry the city; remember the root seq the refugees cite.
                    rootSeq[rootNext] = causeSeq != 0 ? causeSeq : seq;
                    rootCity[rootNext] = (uint)subject;
                    rootNext = (rootNext + 1) % RootMemory;
                    break;
                case "disaster_refugees":
                    for (int r = 0; r < RootMemory; r++)
                    {
                        if (rootSeq[r] != causeSeq || causeSeq == 0) continue;
                        if (FlowCount == MaxFlows) RemoveFlow(0);
                        flows[FlowCount++] = new Flow { FromCity = rootCity[r], ToCity = (uint)subject, StartDay = day };
                        break;
                    }
                    break;
                case "global_heatwave":
                    HeatwaveActive = true;
                    break;
                case "heatwave_ended":
                    HeatwaveActive = false;
                    break;
            }
        }

        void RemoveFlow(int index)
        {
            for (int i = index; i < FlowCount - 1; i++) flows[i] = flows[i + 1];
            FlowCount--;
        }

        /// <summary>Scar size for a city that lost <paramref name="dead"/> of its people; 0 for none. Pure.</summary>
        public static float ScarSize(ulong dead, ulong population)
        {
            if (dead == 0) return 0f;
            double lost = (double)dead / Math.Max(1UL, dead + population);
            return 1.6f + 3.4f * Mathf.Clamp01((float)Math.Sqrt(lost * 200.0));
        }

        public void Draw(float dt, ulong nowDay, int cityCount, PlanetCity[] cities, PlanetOutbreak[] outbreak,
            Vector3[] normals, float globeRadius, Mesh ring, Mesh sphere, Mesh box, Bounds bounds)
        {
            clock += dt;
            DrawnInstances = 0;
            for (int k = 1; k < 5; k++) kindCount[k] = 0;
            scarCount = refugeeCount = heatCount = 0;
            int n = Math.Min(cityCount, MaxCities);
            for (int i = 0; i < n; i++)
            {
                Vector3 nrm = normals[i];
                Quaternion up = Quaternion.FromToRotation(Vector3.up, nrm);
                Vector3 surface = nrm * (globeRadius + 0.4f);
                float scar = ScarSize(outbreak[i].Dead, cities[i].Population);
                if (scar > 0f) scarMatrices[scarCount++] = Matrix4x4.TRS(nrm * (globeRadius + 0.3f), up, new Vector3(scar, 1f, scar));
                if (HeatwaveActive)
                {
                    float stress = Mathf.Clamp01(cities[i].ClimateStress / 100f);
                    float h = (1.4f + 3f * stress) * (0.85f + 0.15f * Mathf.Sin(clock * 3.1f + i));
                    heatMatrices[heatCount++] = Matrix4x4.TRS(nrm * (globeRadius + 0.55f), up, new Vector3(h, 1f, h));
                }
                uint kind = outbreak[i].DisasterKind;
                if (kind < 1 || kind > 4) continue;
                var m = kindMatrices[kind];
                switch (kind)
                {
                    case 1: // Earthquake: two shock rings racing outward, the city marker shaking.
                        for (int r = 0; r < 2; r++)
                        {
                            float t = Mathf.Repeat(clock * 0.9f + r * 0.5f, 1f);
                            float rr = 1.5f + t * 6f;
                            m[kindCount[1]++] = Matrix4x4.TRS(surface + up * new Vector3(Mathf.Sin(clock * 40f) * 0.15f, 0f, 0f), up, new Vector3(rr, 1f, rr));
                        }
                        break;
                    case 2: // Hurricane: cloud balls spinning in a spiral over the city.
                        for (int a = 0; a < SpiralArms; a++)
                        {
                            float ang = clock * 2.2f + a * (Mathf.PI * 2f / SpiralArms);
                            float rr = 0.8f + a * 0.55f;
                            Vector3 off = up * new Vector3(Mathf.Cos(ang) * rr, 1.2f, Mathf.Sin(ang) * rr);
                            m[kindCount[2]++] = Matrix4x4.TRS(surface + off, Quaternion.identity, Vector3.one * (1.1f - a * 0.1f));
                        }
                        break;
                    case 3: // Wildfire: embers rising off the city and fading in size.
                        for (int e = 0; e < EmbersPerFire; e++)
                        {
                            float t = Mathf.Repeat(clock * 0.7f + e / (float)EmbersPerFire, 1f);
                            float ang = e * 2.399f + i;
                            Vector3 off = up * new Vector3(Mathf.Cos(ang) * 0.9f, t * 4.5f, Mathf.Sin(ang) * 0.9f);
                            m[kindCount[3]++] = Matrix4x4.TRS(surface + off, Quaternion.identity, Vector3.one * (0.9f * (1f - t) + 0.2f));
                        }
                        break;
                    case 4: // Flood: a wide water sheet that slowly breathes.
                        float fr = 5.5f + 0.8f * Mathf.Sin(clock * 0.8f + i);
                        m[kindCount[4]++] = Matrix4x4.TRS(nrm * (globeRadius + 0.35f), up, new Vector3(fr, 1f, fr));
                        break;
                }
            }
            for (int f = 0; f < FlowCount; f++)
            {
                int ia = (int)flows[f].FromCity - 1, ib = (int)flows[f].ToCity - 1;
                if (ia < 0 || ib < 0 || ia >= n || ib >= n) continue;
                for (int d = 0; d < DotsPerFlow; d++)
                {
                    float t = Mathf.Repeat(clock * 0.3f + d / (float)DotsPerFlow, 1f);
                    Vector3 arc = Vector3.Slerp(normals[ia], normals[ib], t).normalized * (globeRadius + 0.6f + Mathf.Sin(t * Mathf.PI) * 1.6f);
                    refugeeMatrices[refugeeCount++] = Matrix4x4.TRS(arc, Quaternion.identity, Vector3.one * 0.55f);
                }
            }
            if (scarCount > 0) Submit(scarMat, ring, scarMatrices, scarCount, bounds);
            if (heatCount > 0) Submit(heatMat, ring, heatMatrices, heatCount, bounds);
            Submit(kindMat[1], ring, kindMatrices[1], kindCount[1], bounds);
            Submit(kindMat[2], sphere, kindMatrices[2], kindCount[2], bounds);
            Submit(kindMat[3], box != null ? box : sphere, kindMatrices[3], kindCount[3], bounds);
            Submit(kindMat[4], ring, kindMatrices[4], kindCount[4], bounds);
            if (refugeeCount > 0) Submit(refugeeMat, sphere, refugeeMatrices, refugeeCount, bounds);
        }

        void Submit(Material mat, Mesh mesh, Matrix4x4[] matrices, int count, Bounds bounds)
        {
            if (mat == null || mesh == null || count <= 0) return;
            var p = new RenderParams(mat) { worldBounds = bounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            Graphics.RenderMeshInstanced(p, mesh, 0, matrices, count);
            DrawnInstances += count;
        }

        public void Dispose()
        {
            foreach (var m in kindMat) RegionEffects.DestroyMaterial(m);
            RegionEffects.DestroyMaterial(scarMat);
            RegionEffects.DestroyMaterial(refugeeMat);
            RegionEffects.DestroyMaterial(heatMat);
        }
    }
}
