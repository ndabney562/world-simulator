using System.Collections;
using NUnit.Framework;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using WorldSim.Bridge;
using WorldSim.Rendering;

namespace WorldSim.Tests.EditMode
{
    public sealed class PlanetBridgeTests
    {
        [Test]
        public void NativePlanetWarpsTenYearsDeterministicallyAndModelsInterventions()
        {
            using var a = NativePlanet.Create(71449UL, 0L);
            using var b = NativePlanet.Create(71449UL, 0L);

            Assert.That(a.Apply(4, 1, 0), Is.GreaterThan(0UL));
            Assert.That(b.Apply(4, 1, 0), Is.GreaterThan(0UL));

            a.StepDays(3650);
            b.StepDays(3650);

            var sa = a.Summary();
            var sb = b.Summary();
            Assert.That(sa.Day, Is.EqualTo(3650UL));
            Assert.That(sa.CityCount, Is.EqualTo(12u));
            Assert.That(sa.StateHash, Is.EqualTo(sb.StateHash));

            var cities = new PlanetCity[16];
            Assert.That(a.FillCities(cities), Is.EqualTo(12));
            Assert.That(cities[0].NameText(), Is.Not.Empty);

            var events = new PlanetEvent[16];
            Assert.That(a.FillEvents(0, events), Is.GreaterThanOrEqualTo(2));
            Assert.That(events[0].KindText(), Is.Not.Empty);
        }

        [Test]
        public void NativePlanetReportsOutbreakToll_Disasters_AndRealCorridors()
        {
            using var planet = NativePlanet.Create(42UL, 0L);
            Assert.That(planet.Status().WorldStatus, Is.EqualTo(0u));
            Assert.That(planet.Status().StartingPopulation, Is.GreaterThan(0UL));

            var corridors = new PlanetCorridor[32];
            Assert.That(planet.FillCorridors(corridors), Is.EqualTo(18));
            Assert.That(corridors[0].FromCity, Is.Not.EqualTo(corridors[0].ToCity));

            Assert.That(planet.Apply(2, 2, 30), Is.GreaterThan(0UL));
            Assert.That(planet.Apply(PlanetStatusRules.ApplyDisaster, 4, (int)PlanetStatusRules.DisasterKindAuto), Is.GreaterThan(0UL));
            planet.StepDays(12);
            var status = planet.Status();
            Assert.That(status.TotalInfected, Is.GreaterThan(0UL));
            Assert.That(status.TotalDead, Is.GreaterThan(0UL));
            Assert.That(status.WorldStatus, Is.GreaterThanOrEqualTo(1u));
            Assert.That(status.ActiveDisasters, Is.EqualTo(1u));

            var rows = new PlanetOutbreak[16];
            Assert.That(planet.FillOutbreak(rows), Is.EqualTo(12));
            Assert.That(rows[3].Id, Is.EqualTo(4u));
            Assert.That(rows[3].DisasterKind, Is.InRange(1u, 4u));
            ulong infected = 0;
            for (int i = 0; i < 12; i++) infected += rows[i].Infected;
            Assert.That(infected, Is.EqualTo(status.TotalInfected));
        }

        [Test]
        public void PlanetStatusTextReadsLikeAGameMeter()
        {
            var calm = new PlanetStatus { StartingPopulation = 100_000_000UL };
            Assert.That(WorldSim.UI.PlanetStatusText.Meter(calm, 7), Is.EqualTo("WORLD STABLE · Day 7"));
            Assert.That(WorldSim.UI.PlanetStatusText.FillPercent(calm), Is.EqualTo(4f));

            var bad = new PlanetStatus { TotalInfected = 2_500_000UL, TotalDead = 120_000UL, StartingPopulation = 100_000_000UL, WorldStatus = 2, ActiveDisasters = 1 };
            Assert.That(WorldSim.UI.PlanetStatusText.Toll(bad, 5, 1, 2),
                Is.EqualTo("2.5M infected in 5 cities · 120K dead (0.120%) · 1 disaster · 2 routes carrying it"));
            Assert.That(WorldSim.UI.PlanetStatusText.FillPercent(bad), Is.EqualTo(24f).Within(0.01f));

            Assert.That(WorldSim.UI.PlanetStatusText.Toll(bad, 1, 0, 0), Does.Contain("infected in 1 city ·"));

            var lost = new PlanetStatus { TotalDead = 600_000UL, StartingPopulation = 100_000_000UL, WorldStatus = 3 };
            Assert.That(WorldSim.UI.PlanetStatusText.FillPercent(lost), Is.EqualTo(100f));
            Assert.That(lost.StatusText, Is.EqualTo("Collapse"));
        }

        [UnityTest]
        public IEnumerator SliceDemoSwitchesBetweenBayRidgePlanetGlobeAndTokyo()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            demo.SwitchToPlanetGlobe();
            Assert.That(demo.InPlanetGlobe, Is.True);
            Assert.That(demo.InGlobalRegion, Is.False);
            Assert.That(demo.CyclePlanetCity(), Is.EqualTo(2u));
            Assert.That(demo.ApplyPlanetIntervention(2, 30), Is.GreaterThan(0UL));
            demo.WarpPlanetDays(30);
            Assert.That(demo.ActivePlanet.LastSummary.Day, Is.EqualTo(30UL));
            Assert.That(demo.ActivePlanet.EventCount, Is.GreaterThan(0));
            yield return null;
            demo.DrawInstances();

            Assert.That(demo.SwitchToRegion("jp-tokyo-shibuya", "Shibuya, Tokyo"), Is.True);
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InGlobalRegion, Is.True);

            demo.ReturnToBayRidge();
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InGlobalRegion, Is.False);
            yield return new ExitPlayMode();
        }
    }
}
