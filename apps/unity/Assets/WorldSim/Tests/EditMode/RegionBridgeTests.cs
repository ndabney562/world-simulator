using System.Collections;
using NUnit.Framework;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using WorldSim.Bridge;
using WorldSim.Providers;
using WorldSim.Rendering;

namespace WorldSim.Tests.EditMode
{
    public sealed class RegionBridgeTests
    {
        [UnityTest]
        public IEnumerator SliceDemoSwitchesToTokyoAndDrawsWithoutErrors()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            Assert.That(demo.SwitchToRegion("jp-tokyo-shibuya", "Shibuya, Tokyo"), Is.True);
            Assert.That(demo.InGlobalRegion, Is.True);
            ulong firstTarget = demo.ActiveRegion.PrimaryBuildingId;
            ulong nextTarget = demo.CycleRegionTarget();
            Assert.That(nextTarget, Is.Not.EqualTo(0UL));
            Assert.That(nextTarget, Is.Not.EqualTo(firstTarget));
            Assert.That(demo.ApplyRegionIntervention(5, 0), Is.GreaterThan(0UL));
            Assert.That(demo.ApplyRegionIntervention(1, 10), Is.GreaterThan(0UL));
            Assert.That(demo.ActiveRegion, Is.Not.Null);
            Assert.That(demo.ActiveRegion.EventCount, Is.GreaterThan(0));
            yield return null;
            demo.DrawInstances();
            demo.InspectScreenPoint(new Vector2(Screen.width * 0.5f, Screen.height * 0.5f));

            demo.ReturnToBayRidge();
            Assert.That(demo.InGlobalRegion, Is.False);
            yield return new ExitPlayMode();
        }

        [UnityTest]
        public IEnumerator PhotorealTilesReplaceProceduralCityInNycAndGlobalCitiesWithFallback()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;
            var backdrop = demo.EarthBackdrop;
            Assert.That(backdrop, Is.Not.Null);
            var massing = GameObject.Find("Native real block massing");
            var ground = GameObject.Find("Presentation ground plane");
            Assert.That(massing, Is.Not.Null);
            Assert.That(ground, Is.Not.Null);

            // Batch mode never streams: the procedural city is the fallback view.
            Assert.That(demo.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
            Assert.That(massing.activeSelf && ground.activeSelf, Is.True);

            // Tiles stream and load over NYC: they become the primary view.
            backdrop.SetBackdropEnabled(true);
            backdrop.MarkTilesReady();
            Assert.That(demo.TilesArePrimary, Is.True);
            Assert.That(massing.activeSelf || ground.activeSelf, Is.False);
            demo.DrawInstances();

            // A Global City: procedural placeholder until its tiles load, then tiles.
            Assert.That(demo.SwitchToRegion("jp-tokyo-shibuya", "Shibuya, Tokyo"), Is.True);
            Assert.That(demo.TilesArePrimary, Is.False);
            Assert.That(demo.ActiveRegion.ProceduralSceneryHidden, Is.False);
            backdrop.MarkTilesReady();
            Assert.That(demo.ActiveRegion.ProceduralSceneryHidden, Is.True);
            demo.DrawInstances();

            // Tiles fail (bad token, offline): the procedural city comes back everywhere.
            LogAssert.Expect(LogType.Warning, new System.Text.RegularExpressions.Regex("Google Photorealistic 3D Tiles unavailable"));
            backdrop.ReportTilesUnavailable("HTTP 403");
            Assert.That(demo.ActiveRegion.ProceduralSceneryHidden, Is.False);
            demo.ReturnToBayRidge();
            Assert.That(demo.CityView, Is.EqualTo(CityViewMode.ProceduralFallback));
            Assert.That(massing.activeSelf && ground.activeSelf, Is.True);
            yield return new ExitPlayMode();
        }

        [Test]
        public void NativeRegionLoadsTokyoAndLondonFromResourcesAndSimulates()
        {
            foreach (var (resource, expectedResidentsMin) in new[] { ("Regions/jp-tokyo-shibuya", 400u), ("Regions/gb-london-soho", 300u) })
            {
                var asset = Resources.Load<TextAsset>(resource);
                Assert.That(asset, Is.Not.Null, "Missing " + resource);

                using var region = NativeRegion.Create(asset.text, 71449UL, 0L);
                var s0 = region.Summary();
                Assert.That(s0.TotalResidents, Is.GreaterThanOrEqualTo(expectedResidentsMin));
                Assert.That(s0.L1Count + s0.L2Count, Is.EqualTo(s0.TotalResidents));

                region.SetCamera(0.0, 0.0, 60.0);
                region.Step(60);
                ulong seq = region.Apply(1, 0, 20);
                Assert.That(seq, Is.GreaterThan(0UL));

                var s1 = region.Summary();
                Assert.That(s1.Tick, Is.EqualTo(60UL));
                Assert.That(s1.StormActive, Is.EqualTo(1u));
                Assert.That(s1.L1Count + s1.L2Count, Is.EqualTo(s1.TotalResidents));

                var buildings = new RegionBuilding[64];
                int bCount = region.FillBuildings(buildings);
                Assert.That(bCount, Is.EqualTo(24));

                var agents = new RegionAgent[1024];
                int aCount = region.FillAgents(agents);
                Assert.That(aCount, Is.EqualTo((int)s1.TotalResidents));

                var stats = region.SocietyStats();
                Assert.That(stats.HouseholdCount, Is.GreaterThan(0u));
                Assert.That(stats.GoalsTotal, Is.EqualTo(4u));

                var goals = new RegionGoal[8];
                int gCount = region.FillGoals(goals);
                Assert.That(gCount, Is.EqualTo(4));
                Assert.That(goals[0].TitleText(), Is.Not.Empty);

                var events = new RegionEvent[16];
                int eCount = region.FillEvents(0, events);
                Assert.That(eCount, Is.GreaterThanOrEqualTo(2));
                Assert.That(events[0].KindText(), Is.Not.Empty);
            }
        }

        [Test]
        public void NativeRegionCompletesOrderAndDisorderGoalsAcrossFfi()
        {
            var asset = Resources.Load<TextAsset>("Regions/gb-london-soho");
            Assert.That(asset, Is.Not.Null);

            using (var orderRegion = NativeRegion.Create(asset.text, 99UL, 0L))
            {
                var buildings = new RegionBuilding[64];
                int bCount = orderRegion.FillBuildings(buildings);
                for (int r = 0; r < 3; r++)
                    for (int i = 0; i < bCount; i++)
                        if (buildings[i].ResidentialUnits > 0)
                            orderRegion.Apply(5, buildings[i].SourceId, 0);

                var goals = new RegionGoal[8];
                orderRegion.FillGoals(goals);
                Assert.That(goals[0].Completed, Is.EqualTo(1u));
            }

            using (var disorderRegion = NativeRegion.Create(asset.text, 99UL, 0L))
            {
                var buildings = new RegionBuilding[64];
                int bCount = disorderRegion.FillBuildings(buildings);
                for (int r = 0; r < 3; r++)
                    for (int i = 0; i < bCount; i++)
                        if (buildings[i].ResidentialUnits > 0)
                            disorderRegion.Apply(6, buildings[i].SourceId, 0);

                var goals = new RegionGoal[8];
                disorderRegion.FillGoals(goals);
                Assert.That(goals[1].Completed, Is.EqualTo(1u));
            }
        }

        [Test]
        public void AllExpandedGlobalCitiesLoadCleanlyWithSceneryInRegionRenderer()
        {
            var cities = new[]
            {
                ("fr-paris", "Le Marais, Paris"),
                ("br-sao-paulo", "Paulista, Sao Paulo"),
                ("eg-cairo", "Zamalek, Cairo"),
                ("in-mumbai", "Colaba, Mumbai"),
                ("au-sydney", "Surry Hills, Sydney"),
                ("ng-lagos", "Victoria Island, Lagos"),
                ("us-los-angeles", "Downtown, Los Angeles"),
                ("sg-singapore", "Marina Bay, Singapore"),
                ("no-oslo", "Grunerlokka, Oslo"),
            };
            using var renderer = new WorldSim.Rendering.RegionRenderer();
            foreach (var (id, name) in cities)
            {
                Assert.That(renderer.LoadCity(id, name, 71449UL, 0L), Is.True, $"Failed to load {id}");
                Assert.That(renderer.Active, Is.True);
                Assert.That(renderer.ActiveResourceId, Is.EqualTo(id));
                Assert.That(renderer.LastSummary.TotalResidents, Is.GreaterThan(0u));
            }
            renderer.Unload();
            Assert.That(renderer.ActiveResourceId, Is.EqualTo(""));
        }

        [Test]
        public void CityPalettesProvideDistinctColorsAcrossGlobalCities()
        {
            WorldSim.Rendering.RegionRenderer.GetCityPalette("jp-tokyo-shibuya", out var tRes, out var tCom, out _, out _, out var tLmk, out var tGnd);
            WorldSim.Rendering.RegionRenderer.GetCityPalette("eg-cairo", out var cRes, out var cCom, out _, out _, out var cLmk, out var cGnd);
            WorldSim.Rendering.RegionRenderer.GetCityPalette("au-sydney", out var sRes, out var sCom, out _, out _, out var sLmk, out var sGnd);
            Assert.That(tCom, Is.Not.EqualTo(cCom));
            Assert.That(cGnd, Is.Not.EqualTo(sGnd));
            Assert.That(tLmk, Is.Not.EqualTo(sLmk));
            Assert.That(tRes, Is.Not.EqualTo(cRes));
            Assert.That(sRes, Is.Not.EqualTo(tRes));
        }

        [Test]
        public void RegionRendererDrawsSceneryWithLampsAndLandmarksZeroGc()
        {
            using var renderer = new WorldSim.Rendering.RegionRenderer();
            Assert.That(renderer.LoadCity("fr-paris", "Le Marais, Paris", 71449UL, 0L), Is.True);
            var bar = Mesh.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            var shader = Shader.Find("Universal Render Pipeline/Lit");
            if (bar != null && shader != null)
            {
                var mat = new Material(shader) { enableInstancing = true };
                var mats = new[] { mat, mat, mat, mat };
                renderer.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    bar, mats, mat, bar, mat, null, null, bar, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                long before = System.GC.GetAllocatedBytesForCurrentThread();
                renderer.TickAndDraw(0u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    bar, mats, mat, bar, mat, null, null, bar, mat, mat, mat, mat, mat, mat, mat, mat, mat, mat);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                Object.DestroyImmediate(mat);
                Object.DestroyImmediate(bar);
            }
        }
    }
}
