using NUnit.Framework;
using UnityEngine;
using WorldSim.Bridge;
using WorldSim.Rendering;

namespace WorldSim.Tests.EditMode
{
    /// <summary>Per-scale action visuals (ADR 0043): city, globe and micro tiers.</summary>
    public sealed class ActionVisualsTests
    {
        static readonly Bounds Big = new Bounds(Vector3.zero, Vector3.one * 5000f);

        [Test]
        public void RegionEffectsClassifyEveryRegionAction()
        {
            Assert.That(RegionEffects.Classify("outbreak_triggered"), Is.EqualTo(RegionEffects.Kind.Outbreak));
            Assert.That(RegionEffects.Classify("aid_delivered"), Is.EqualTo(RegionEffects.Kind.Aid));
            Assert.That(RegionEffects.Classify("civic_calm"), Is.EqualTo(RegionEffects.Kind.Calm));
            Assert.That(RegionEffects.Classify("civic_disrupt"), Is.EqualTo(RegionEffects.Kind.Disrupt));
            Assert.That(RegionEffects.Classify("power_outage"), Is.EqualTo(RegionEffects.Kind.Outage));
            Assert.That(RegionEffects.Classify("storm_started"), Is.EqualTo(RegionEffects.Kind.None), "The storm is drawn from the summary, not as a building effect.");
            Assert.That(RegionEffects.Classify("power_restored"), Is.EqualTo(RegionEffects.Kind.None));
            Assert.That(RegionEffects.Classify(""), Is.EqualTo(RegionEffects.Kind.None));
        }

        [Test]
        public void RegionEffectStrengthFadesOverItsLifetime()
        {
            var k = RegionEffects.Kind.Calm;
            ulong life = RegionEffects.LifetimeTicks(k);
            Assert.That(life, Is.EqualTo(60UL));
            Assert.That(RegionEffects.Strength(k, 100, 100), Is.EqualTo(1f));
            Assert.That(RegionEffects.Strength(k, 100, 130), Is.EqualTo(0.5f).Within(1e-5f));
            Assert.That(RegionEffects.Strength(k, 100, 160), Is.Zero);
            Assert.That(RegionEffects.Strength(k, 100, 90), Is.EqualTo(1f), "An event stamped after now is at full strength.");
            Assert.That(RegionEffects.Strength(RegionEffects.Kind.None, 0, 0), Is.Zero);
            Assert.That(RegionEffects.LifetimeTicks(RegionEffects.Kind.Outage), Is.GreaterThan(RegionEffects.LifetimeTicks(RegionEffects.Kind.Outbreak)));
        }

        [Test]
        public void RegionEffectsIngestDedupesReplacesRestoresAndPrunes()
        {
            using var fx = new RegionEffects();
            fx.IngestOne(5, 10, 77, "outbreak_triggered", 10);
            Assert.That(fx.ActiveCount, Is.EqualTo(1));
            Assert.That(fx.GetActive(0).Kind, Is.EqualTo(RegionEffects.Kind.Outbreak));

            // Seen and older sequence numbers are ignored.
            fx.IngestOne(5, 10, 78, "aid_delivered", 10);
            fx.IngestOne(4, 10, 79, "civic_calm", 10);
            Assert.That(fx.ActiveCount, Is.EqualTo(1));

            // The same kind on the same building replaces the effect and restarts it.
            fx.IngestOne(6, 50, 77, "outbreak_triggered", 50);
            Assert.That(fx.ActiveCount, Is.EqualTo(1));
            Assert.That(fx.GetActive(0).StartTick, Is.EqualTo(50UL));

            // An outage stays until its restore event for that building.
            fx.IngestOne(7, 50, 90, "power_outage", 50);
            fx.IngestOne(8, 51, 91, "power_restored", 51);
            Assert.That(fx.ActiveCount, Is.EqualTo(2), "A restore for another building leaves the outage.");
            fx.IngestOne(9, 52, 90, "power_restored", 52);
            Assert.That(fx.ActiveCount, Is.EqualTo(1));

            // An event that has already faded is not added; a live one fades out on prune.
            fx.IngestOne(10, 0, 92, "aid_delivered", 1000);
            Assert.That(fx.ActiveCount, Is.EqualTo(1));
            fx.Prune(50 + RegionEffects.LifetimeTicks(RegionEffects.Kind.Outbreak));
            Assert.That(fx.ActiveCount, Is.Zero);

            fx.Reset();
            fx.IngestOne(1, 0, 1, "civic_disrupt", 0);
            Assert.That(fx.ActiveCount, Is.EqualTo(1), "Reset forgets the sequence numbers it has seen.");
        }

        [Test]
        public void RegionEffectsKeepTheNewestWhenFull()
        {
            using var fx = new RegionEffects();
            for (int i = 0; i < RegionEffects.MaxActive + 3; i++)
                fx.IngestOne((ulong)(i + 1), 0, (ulong)(100 + i), "civic_calm", 0);
            Assert.That(fx.ActiveCount, Is.EqualTo(RegionEffects.MaxActive));
            Assert.That(fx.GetActive(RegionEffects.MaxActive - 1).Building, Is.EqualTo((ulong)(100 + RegionEffects.MaxActive + 2)));
            Assert.That(fx.GetActive(0).Building, Is.EqualTo(103UL));
        }

        [Test]
        public void RegionAidOnABigBuildingStartsAnEffectPastTheHudWindow()
        {
            using var renderer = new RegionRenderer();
            Assert.That(renderer.LoadCity("jp-tokyo-shibuya", "Shibuya, Tokyo", 71449UL, 0L), Is.True);
            bool crowded = false;
            for (int i = 0; i < 64 && !crowded; i++)
            {
                ulong building = renderer.CycleTargetBuilding();
                ulong root = renderer.ApplyIntervention(3, building, 0);
                Assert.That(root, Is.GreaterThan(0UL));
                ulong newest = renderer.GetEvent(renderer.EventCount - 1).Seq;
                if (newest - root < 16) continue;
                // The root aid_delivered event is already out of the 16-event HUD window here.
                crowded = true;
                bool aid = false;
                for (int a = 0; a < renderer.Effects.ActiveCount; a++)
                {
                    var fx = renderer.Effects.GetActive(a);
                    aid |= fx.Kind == RegionEffects.Kind.Aid && fx.Building == building;
                }
                Assert.That(aid, Is.True, "Aid on a building with 16+ residents still starts its effect.");
            }
            Assert.That(crowded, Is.True, "Shibuya has a building whose aid emits 16+ follow-up events.");
        }

        [Test]
        public void RegionRendererShowsInterventionsAndDrawsEffectsZeroGc()
        {
            using var renderer = new RegionRenderer();
            Assert.That(renderer.LoadCity("jp-tokyo-shibuya", "Shibuya, Tokyo", 71449UL, 0L), Is.True);
            Assert.That(renderer.Effects, Is.Not.Null);
            Assert.That(renderer.Effects.ActiveCount, Is.Zero);
            Assert.That(renderer.ApplyIntervention(2, 0, 120), Is.GreaterThan(0UL));
            Assert.That(renderer.ApplyIntervention(4, 0, 120), Is.GreaterThan(0UL));
            Assert.That(renderer.ApplyIntervention(1, 0, 60), Is.GreaterThan(0UL));
            bool outbreak = false, outage = false;
            for (int i = 0; i < renderer.Effects.ActiveCount; i++)
            {
                outbreak |= renderer.Effects.GetActive(i).Kind == RegionEffects.Kind.Outbreak;
                outage |= renderer.Effects.GetActive(i).Kind == RegionEffects.Kind.Outage;
            }
            Assert.That(outbreak && outage, Is.True, "Outbreak and outage both start an effect on their building.");

            var bar = Mesh.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            var ring = ToyMeshes.Ring();
            var shader = Shader.Find("Universal Render Pipeline/Lit");
            Assume.That(shader, Is.Not.Null);
            var mat = new Material(shader) { enableInstancing = true };
            var mats = new[] { mat, mat, mat, mat };
            try
            {
                // Step so the outbreak makes residents sick, then warm the draw.
                for (int i = 0; i < 20; i++)
                    renderer.TickAndDraw(40u, 0.5f, Big, bar, mats, mat, bar, mat, ring, mat, sphere, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                Assert.That(renderer.HealthyAgentCount + renderer.SickAgentCount, Is.GreaterThan(0));
                if (renderer.LastSummary.SickCount == 0) Assert.That(renderer.SickAgentCount, Is.Zero);

                renderer.TickAndDraw(0u, 0.016f, Big, bar, mats, mat, bar, mat, ring, mat, sphere, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                Assert.That(renderer.Effects.DrawnInstances, Is.GreaterThan(0));
                Assert.That(renderer.Effects.StormVisible, Is.EqualTo(renderer.LastSummary.StormActive != 0));

                long before = System.GC.GetAllocatedBytesForCurrentThread();
                for (int i = 0; i < 10; i++)
                    renderer.TickAndDraw(0u, 0.016f, Big, bar, mats, mat, bar, mat, ring, mat, sphere, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);

                // Photoreal tiles hide the procedural city, not the effects.
                renderer.ProceduralSceneryHidden = true;
                renderer.TickAndDraw(0u, 0.016f, Big, bar, mats, mat, bar, mat, ring, mat, sphere, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                Assert.That(renderer.Effects.DrawnInstances, Is.GreaterThan(0));

                renderer.Unload();
                Assert.That(renderer.Effects.ActiveCount, Is.Zero);
                Assert.That(renderer.SickAgentCount, Is.Zero);
            }
            finally
            {
                Object.DestroyImmediate(mat);
                Object.DestroyImmediate(bar);
                Object.DestroyImmediate(ring);
            }
        }

        [Test]
        public void GlobeEffectsTrackRefugeeFlowsAndHeatwaves()
        {
            using var fx = new GlobeEffects();
            // Root disaster on city 3 (seq 10), its consequence (seq 11, cause 10), refugees to city 5 (cause 10).
            fx.IngestOne(10, 100, 3, 0, "disaster_struck");
            fx.IngestOne(11, 100, 3, 10, "disaster_struck");
            fx.IngestOne(12, 100, 5, 10, "disaster_refugees");
            Assert.That(fx.FlowCount, Is.EqualTo(1));
            Assert.That(fx.GetFlow(0).FromCity, Is.EqualTo(3u));
            Assert.That(fx.GetFlow(0).ToCity, Is.EqualTo(5u));
            Assert.That(fx.GetFlow(0).StartDay, Is.EqualTo(100UL));

            // Refugees citing an unknown root, or no root, draw nothing; a seen seq is ignored.
            fx.IngestOne(13, 101, 6, 999, "disaster_refugees");
            fx.IngestOne(14, 101, 6, 0, "disaster_refugees");
            fx.IngestOne(12, 101, 6, 10, "disaster_refugees");
            Assert.That(fx.FlowCount, Is.EqualTo(1));

            fx.IngestOne(15, 102, 0, 0, "global_heatwave");
            Assert.That(fx.HeatwaveActive, Is.True);
            fx.IngestOne(16, 140, 0, 0, "heatwave_ended");
            Assert.That(fx.HeatwaveActive, Is.False);

            // Flows end after FlowDays.
            fx.Ingest(new PlanetEvent[0], 0, 100 + GlobeEffects.FlowDays - 1);
            Assert.That(fx.FlowCount, Is.EqualTo(1));
            fx.Ingest(new PlanetEvent[0], 0, 100 + GlobeEffects.FlowDays);
            Assert.That(fx.FlowCount, Is.Zero);

            fx.Reset();
            Assert.That(fx.HeatwaveActive, Is.False);
            fx.IngestOne(1, 0, 2, 0, "disaster_struck");
            fx.IngestOne(2, 0, 4, 1, "disaster_refugees");
            Assert.That(fx.FlowCount, Is.EqualTo(1), "Reset forgets the sequence numbers it has seen.");
        }

        [Test]
        public void GlobeEffectsKeepTheNewestFlowsWhenFull()
        {
            using var fx = new GlobeEffects();
            ulong seq = 1;
            for (uint i = 0; i < GlobeEffects.MaxFlows + 2; i++)
            {
                ulong root = seq;
                fx.IngestOne(seq++, i, 1, 0, "disaster_struck");
                fx.IngestOne(seq++, i, 2 + i % 10, root, "disaster_refugees");
            }
            Assert.That(fx.FlowCount, Is.EqualTo(GlobeEffects.MaxFlows));
            Assert.That(fx.GetFlow(GlobeEffects.MaxFlows - 1).StartDay, Is.EqualTo((ulong)(GlobeEffects.MaxFlows + 1)));
        }

        [Test]
        public void ScarSizeGrowsWithTheShareOfPeopleLost()
        {
            Assert.That(GlobeEffects.ScarSize(0, 1_000_000), Is.Zero);
            float small = GlobeEffects.ScarSize(10, 1_000_000);
            float mid = GlobeEffects.ScarSize(1_000, 1_000_000);
            float big = GlobeEffects.ScarSize(100_000, 1_000_000);
            Assert.That(small, Is.GreaterThanOrEqualTo(1.6f));
            Assert.That(mid, Is.GreaterThan(small));
            Assert.That(big, Is.GreaterThan(mid));
            Assert.That(big, Is.LessThanOrEqualTo(5f));
            Assert.That(GlobeEffects.ScarSize(5, 0), Is.EqualTo(5f).Within(1e-5f), "A city with nobody left gets the largest scar.");
        }

        [Test]
        public void PlanetGlobeDrawsDisasterAndOutbreakEffectsZeroGc()
        {
            using var globe = new PlanetGlobeView();
            globe.Load(71449UL, 0L);
            Assert.That(globe.Effects, Is.Not.Null);
            globe.ApplyIntervention(2, 45);
            globe.ApplyIntervention(1, 30);
            globe.ApplyIntervention(PlanetStatusRules.ApplyDisaster, 1);
            Assert.That(globe.Effects.HeatwaveActive, Is.True);
            Assert.That(globe.DisasterCityCount, Is.GreaterThanOrEqualTo(1));

            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            var bar = Mesh.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            var ring = ToyMeshes.Ring();
            var shader = Shader.Find("Universal Render Pipeline/Unlit");
            Assume.That(shader, Is.Not.Null);
            var mat = new Material(shader) { enableInstancing = true };
            var stars = new[] { Matrix4x4.identity };
            try
            {
                globe.TickAndDraw(0u, 0.016f, Big, sphere, mat, bar, mat, mat, mat, mat, mat, stars, ring, mat, mat, mat, mat);
                Assert.That(globe.Effects.DrawnInstances, Is.GreaterThan(0));
                long before = System.GC.GetAllocatedBytesForCurrentThread();
                for (int i = 0; i < 10; i++)
                    globe.TickAndDraw(0u, 0.016f, Big, sphere, mat, bar, mat, mat, mat, mat, mat, stars, ring, mat, mat, mat, mat);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                globe.Unload();
                Assert.That(globe.Effects.HeatwaveActive, Is.False);
                Assert.That(globe.Effects.FlowCount, Is.Zero);
            }
            finally
            {
                Object.DestroyImmediate(mat);
                Object.DestroyImmediate(bar);
                Object.DestroyImmediate(ring);
            }
        }

        [Test]
        public void MicroTierVirusCountFollowsPrevalence()
        {
            Assert.That(CosmicScaleView.VisibleVirusCount(0f), Is.EqualTo(4));
            Assert.That(CosmicScaleView.VisibleVirusCount(-1f), Is.EqualTo(4));
            Assert.That(CosmicScaleView.VisibleVirusCount(float.NaN), Is.EqualTo(4));
            Assert.That(CosmicScaleView.VisibleVirusCount(0.05f), Is.EqualTo(36));
            Assert.That(CosmicScaleView.VisibleVirusCount(1f), Is.EqualTo(36));
            Assert.That(CosmicScaleView.VisibleVirusCount(0.0125f), Is.EqualTo(20), "A quarter of the way to 5% shows half the extra virions (square root).");
            int last = 0;
            for (int i = 0; i <= 50; i++)
            {
                int n = CosmicScaleView.VisibleVirusCount(i / 1000f);
                Assert.That(n, Is.GreaterThanOrEqualTo(last));
                last = n;
            }

            using var view = new CosmicScaleView();
            view.InfectionPrevalence = 0.0125f;
            Assert.That(view.VisibleViruses, Is.EqualTo(20));
        }
    }
}
