using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// City-tier visuals for every region intervention: outbreak spores over the target building and sick-tinted
    /// residents, aid glow, calm and disrupt rings, power-outage darkening, and storm clouds over the city (the
    /// rain itself is SliceDemo's weather particles). Works the same over the procedural city and photoreal tiles,
    /// since both share the region's east/north metres (ADR 0043).
    /// Presentation only: reads the region's committed events and summary, never writes simulation state.
    /// Fixed arrays, no per-frame allocation, well inside the iPhone 16 Pro instance budget (about 200 instances).
    /// </summary>
    public sealed class RegionEffects : IDisposable
    {
        public enum Kind : byte { None = 0, Outbreak = 1, Aid = 2, Calm = 3, Disrupt = 4, Outage = 5 }

        public struct Active
        {
            public Kind Kind;
            public ulong Building;
            public ulong StartTick;
        }

        public const int MaxActive = 8;
        /// <summary>Residents below this health read as sick.</summary>
        public const uint SickHealth = 60;
        const int Sparks = 6, Clouds = 4;

        readonly Active[] active = new Active[MaxActive];
        public int ActiveCount { get; private set; }
        public Active GetActive(int i) => active[i];
        /// <summary>Instances submitted by the last draw, for tests.</summary>
        public int DrawnInstances { get; private set; }
        public bool StormVisible { get; private set; }

        readonly Matrix4x4[] ringA = new Matrix4x4[MaxActive], sparkA = new Matrix4x4[MaxActive * Sparks];
        readonly Matrix4x4[][] ringByKind = new Matrix4x4[6][], sparkByKind = new Matrix4x4[6][];
        readonly int[] ringCount = new int[6], sparkCount = new int[6];
        readonly Matrix4x4[] outageBoxes = new Matrix4x4[MaxActive], outageLamps = new Matrix4x4[MaxActive];
        int outageCount;
        readonly Matrix4x4[] clouds = new Matrix4x4[Clouds];
        ulong lastSeq;
        readonly Material[] ringMat = new Material[6], sparkMat = new Material[6];
        Material outageMat, outageLampMat, cloudMat, sickMat;
        float clock;

        public RegionEffects()
        {
            for (int k = 1; k < 6; k++)
            {
                ringByKind[k] = new Matrix4x4[MaxActive];
                sparkByKind[k] = new Matrix4x4[MaxActive * Sparks];
            }
            ringMat[(int)Kind.Outbreak] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region outbreak ring", new Color(0.45f, 0.9f, 0.2f, 0.55f), true);
            ringMat[(int)Kind.Aid] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region aid ring", new Color(1f, 0.82f, 0.25f, 0.6f), true);
            ringMat[(int)Kind.Calm] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region calm ring", new Color(0.35f, 0.7f, 1f, 0.55f), true);
            ringMat[(int)Kind.Disrupt] = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region disrupt ring", new Color(1f, 0.35f, 0.15f, 0.6f), true);
            sparkMat[(int)Kind.Outbreak] = ProceduralSpaceVisuals.CreateUnlitMaterial("Region spore", new Color(0.6f, 0.95f, 0.25f), true);
            sparkMat[(int)Kind.Aid] = ProceduralSpaceVisuals.CreateUnlitMaterial("Region aid spark", new Color(1f, 0.9f, 0.4f), true);
            sparkMat[(int)Kind.Calm] = ProceduralSpaceVisuals.CreateUnlitMaterial("Region calm mote", new Color(0.55f, 0.82f, 1f), true);
            sparkMat[(int)Kind.Disrupt] = ProceduralSpaceVisuals.CreateUnlitMaterial("Region disrupt ember", new Color(1f, 0.45f, 0.15f), true);
            outageMat = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region outage dark", new Color(0.02f, 0.02f, 0.05f, 0.62f), true);
            outageLampMat = ProceduralSpaceVisuals.CreateUnlitMaterial("Region outage lamp", new Color(1f, 0.75f, 0.1f), true);
            cloudMat = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Region storm cloud", new Color(0.16f, 0.18f, 0.24f, 0.78f), true);
            sickMat = ProceduralSpaceVisuals.CreateUnlitMaterial("Region sick resident", new Color(0.55f, 0.85f, 0.2f), true);
        }

        /// <summary>The material residents below <see cref="SickHealth"/> draw with.</summary>
        public Material SickMaterial => sickMat;

        /// <summary>The effect an event kind starts; <see cref="Kind.None"/> for anything else. Pure.</summary>
        public static Kind Classify(string eventKind)
        {
            switch (eventKind)
            {
                case "outbreak_triggered": return Kind.Outbreak;
                case "aid_delivered": return Kind.Aid;
                case "civic_calm": return Kind.Calm;
                case "civic_disrupt": return Kind.Disrupt;
                case "power_outage": return Kind.Outage;
                default: return Kind.None;
            }
        }

        /// <summary>Ticks an effect stays visible; an outage lasts until its power_restored event. Pure.</summary>
        public static ulong LifetimeTicks(Kind kind) => kind switch
        {
            Kind.Outbreak => 240,
            Kind.Aid => 45,
            Kind.Calm => 60,
            Kind.Disrupt => 60,
            Kind.Outage => 480,
            _ => 0,
        };

        /// <summary>1 at the start, fading to 0 at the end of the lifetime. Pure.</summary>
        public static float Strength(Kind kind, ulong startTick, ulong nowTick)
        {
            ulong life = LifetimeTicks(kind);
            if (life == 0 || nowTick < startTick) return nowTick < startTick ? 1f : 0f;
            ulong age = nowTick - startTick;
            return age >= life ? 0f : 1f - (float)age / life;
        }

        /// <summary>Forgets every effect, for a city change.</summary>
        public void Reset()
        {
            ActiveCount = 0;
            lastSeq = 0;
        }

        /// <summary>
        /// Takes in the newest committed events (oldest first; already-seen sequence numbers are skipped, so an
        /// outage outlives the 16-event window) and drops effects that have faded by <paramref name="nowTick"/>.
        /// </summary>
        public void Ingest(RegionEvent[] events, int eventCount, ulong nowTick)
        {
            for (int i = 0; i < eventCount && i < events.Length; i++)
            {
                var e = events[i];
                // Seen events are skipped before their kind is decoded, so a steady window allocates nothing.
                if (Seen(e.Seq)) continue;
                Accept(e.Seq, e.Tick, e.Subject, e.KindText(), nowTick);
            }
            Prune(nowTick);
        }

        /// <summary>One event, by its fields (the testable core of <see cref="Ingest"/>); a seen sequence number is ignored.</summary>
        public void IngestOne(ulong seq, ulong tick, ulong subject, string kind, ulong nowTick)
        {
            if (Seen(seq)) return;
            Accept(seq, tick, subject, kind, nowTick);
        }

        /// <summary>Drops effects that have faded by <paramref name="nowTick"/>.</summary>
        public void Prune(ulong nowTick)
        {
            for (int a = ActiveCount - 1; a >= 0; a--)
                if (Strength(active[a].Kind, active[a].StartTick, nowTick) <= 0f) Remove(a);
        }

        bool Seen(ulong seq) => lastSeq != 0 && seq <= lastSeq;

        /// <summary>The newest sequence number taken in (0 before any): the cursor for draining every unseen event.</summary>
        public ulong LastSeq => lastSeq;

        void Accept(ulong seq, ulong tick, ulong subject, string kindText, ulong nowTick)
        {
            lastSeq = seq;
            if (kindText == "power_restored")
            {
                for (int a = 0; a < ActiveCount; a++)
                    if (active[a].Kind == Kind.Outage && active[a].Building == subject) { Remove(a); break; }
                return;
            }
            Kind kind = Classify(kindText);
            if (kind == Kind.None) return;
            // A new effect on the same building and kind replaces the old one.
            for (int a = 0; a < ActiveCount; a++)
                if (active[a].Kind == kind && active[a].Building == subject) { Remove(a); break; }
            if (Strength(kind, tick, nowTick) <= 0f) return;
            if (ActiveCount == MaxActive) Remove(0);
            active[ActiveCount++] = new Active { Kind = kind, Building = subject, StartTick = tick };
        }

        void Remove(int index)
        {
            for (int i = index; i < ActiveCount - 1; i++) active[i] = active[i + 1];
            ActiveCount--;
        }

        public void Draw(float dt, ulong nowTick, RegionBuilding[] buildings, int buildingCount, bool storm,
            float centerE, float centerN, float radius, Mesh box, Mesh sphere, Mesh ring, Bounds bounds)
        {
            clock += dt;
            DrawnInstances = 0;
            for (int k = 1; k < 6; k++) ringCount[k] = sparkCount[k] = 0;
            outageCount = 0;
            for (int i = 0; i < ActiveCount; i++)
            {
                var a = active[i];
                int bi = -1;
                for (int b = 0; b < buildingCount; b++) if (buildings[b].SourceId == a.Building) { bi = b; break; }
                if (bi < 0) continue;
                var bd = buildings[bi];
                float h = Mathf.Max(3.5f, bd.HeightM);
                float s = Strength(a.Kind, a.StartTick, nowTick);
                float reach = Mathf.Max(10f, h * 0.9f);
                int k = (int)a.Kind;
                if (a.Kind == Kind.Outage)
                {
                    outageBoxes[outageCount] = Matrix4x4.TRS(new Vector3(bd.EastM, h * 0.5f, bd.NorthM), Quaternion.identity, new Vector3(reach * 1.5f, h * 1.02f, reach * 1.5f));
                    bool blink = Mathf.Repeat(clock * 1.6f, 1f) < 0.5f;
                    outageLamps[outageCount] = Matrix4x4.TRS(new Vector3(bd.EastM, h + 2.4f, bd.NorthM), Quaternion.identity, Vector3.one * (blink ? 1.8f : 0.01f));
                    outageCount++;
                    continue;
                }
                // Ring pulses outward; spawn time keeps neighbouring effects out of step.
                float pulse = Mathf.Repeat(clock * (a.Kind == Kind.Disrupt ? 1.3f : 0.7f) + (a.Building % 7) * 0.13f, 1f);
                float r = reach * (0.6f + pulse * 1.4f) * (0.5f + 0.5f * s);
                ringByKind[k][ringCount[k]++] = Matrix4x4.TRS(new Vector3(bd.EastM, 0.35f, bd.NorthM), Quaternion.identity, new Vector3(r, 1f, r));
                for (int sp = 0; sp < Sparks; sp++)
                {
                    float ph = Mathf.Repeat(clock * (a.Kind == Kind.Aid ? 0.9f : 0.5f) + sp / (float)Sparks, 1f);
                    float ang = (sp * 2.399f) + (a.Building % 11);
                    float rr = reach * 0.45f * (a.Kind == Kind.Disrupt ? ph : 1f);
                    float y = (a.Kind == Kind.Aid || a.Kind == Kind.Calm ? ph * (h + 6f) : (a.Kind == Kind.Disrupt ? ph * 6f : ph * (h + 3f)));
                    float size = (a.Kind == Kind.Disrupt ? 0.9f : 1.25f) * (0.4f + 0.6f * s);
                    sparkByKind[k][sparkCount[k]++] = Matrix4x4.TRS(new Vector3(bd.EastM + Mathf.Cos(ang) * rr, y, bd.NorthM + Mathf.Sin(ang) * rr), Quaternion.identity, Vector3.one * size);
                }
            }
            for (int k = 1; k < 5; k++)
            {
                if (ringCount[k] > 0 && ring != null) Submit(ringMat[k], ring, ringByKind[k], ringCount[k], bounds);
                if (sparkCount[k] > 0 && sphere != null) Submit(sparkMat[k], sphere, sparkByKind[k], sparkCount[k], bounds);
            }
            if (outageCount > 0 && box != null)
            {
                Submit(outageMat, box, outageBoxes, outageCount, bounds);
                if (sphere != null) Submit(outageLampMat, sphere, outageLamps, outageCount, bounds);
            }
            StormVisible = storm;
            if (storm && sphere != null)
            {
                float span = Mathf.Max(radius, 60f);
                for (int c = 0; c < Clouds; c++)
                {
                    float drift = Mathf.Repeat(clock * 0.012f + c * 0.25f, 1f) - 0.5f;
                    clouds[c] = Matrix4x4.TRS(new Vector3(centerE + drift * span * 1.6f, 70f + c * 5f, centerN + (c - 1.5f) * span * 0.4f), Quaternion.identity, new Vector3(span * 0.9f, 14f, span * 0.6f));
                }
                Submit(cloudMat, sphere, clouds, Clouds, bounds);
            }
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
            foreach (var m in ringMat) DestroyMaterial(m);
            foreach (var m in sparkMat) DestroyMaterial(m);
            DestroyMaterial(outageMat);
            DestroyMaterial(outageLampMat);
            DestroyMaterial(cloudMat);
            DestroyMaterial(sickMat);
        }

        /// <summary>Destroys a runtime material in play mode and in EditMode tests alike.</summary>
        internal static void DestroyMaterial(Material m)
        {
            if (m == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(m);
            else UnityEngine.Object.DestroyImmediate(m);
        }
    }
}
