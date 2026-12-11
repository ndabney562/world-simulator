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
            yield return null;
            demo.DrawInstances();
            Assert.That(demo.InspectScreenPoint(new Vector2(Screen.width * 0.5f, Screen.height * 0.5f)), Is.False);

            demo.ReturnToBayRidge();
            Assert.That(demo.InGlobalRegion, Is.False);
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
            }
        }
    }
}
