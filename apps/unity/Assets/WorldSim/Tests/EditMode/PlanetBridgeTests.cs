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
