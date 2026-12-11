using NUnit.Framework;
using UnityEngine;
using WorldSim.Bridge;

namespace WorldSim.Tests.EditMode
{
    public sealed class RegionBridgeTests
    {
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
