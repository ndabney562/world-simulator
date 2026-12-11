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
    public sealed class SolarBridgeTests
    {
        [Test]
        public void NativeSolarWarpsCenturyDeterministicallyAndModelsCelestialEvents()
        {
            using var a = NativeSolar.Create(71449UL, 0L);
            using var b = NativeSolar.Create(71449UL, 0L);

            Assert.That(a.Apply(1, 0, 6), Is.GreaterThan(0UL));
            Assert.That(b.Apply(1, 0, 6), Is.GreaterThan(0UL));

            a.StepDays(36500);
            b.StepDays(36500);

            var sa = a.Summary();
            var sb = b.Summary();
            Assert.That(sa.Day, Is.EqualTo(36500UL));
            Assert.That(sa.BodyCount, Is.EqualTo(10u));
            Assert.That(sa.StateHash, Is.EqualTo(sb.StateHash));

            var bodies = new CelestialBody[16];
            Assert.That(a.FillBodies(bodies), Is.EqualTo(10));
            Assert.That(bodies[3].NameText(), Is.EqualTo("Earth"));

            var events = new SolarEvent[16];
            Assert.That(a.FillEvents(0, events), Is.GreaterThanOrEqualTo(3));
            Assert.That(events[0].KindText(), Is.Not.Empty);
        }

        [UnityTest]
        public IEnumerator SliceDemoRoundTripsAllFourScalesWithoutErrors()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            Assert.That(demo.SwitchToRegion("jp-tokyo-shibuya", "Shibuya, Tokyo"), Is.True);
            Assert.That(demo.InGlobalRegion, Is.True);

            demo.SwitchToPlanetGlobe();
            Assert.That(demo.InPlanetGlobe, Is.True);
            Assert.That(demo.InGlobalRegion, Is.False);

            demo.SwitchToSolarSystem();
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.CycleSolarBody(), Is.EqualTo(4u));
            Assert.That(demo.ApplySolarIntervention(1, 5), Is.GreaterThan(0UL));
            demo.WarpSolarDays(30);
            Assert.That(demo.ActiveSolar.LastSummary.Day, Is.EqualTo(30UL));
            Assert.That(demo.ActiveSolar.EventCount, Is.GreaterThan(0));
            yield return null;
            demo.DrawInstances();
            Assert.That(demo.InspectScreenPoint(new Vector2(Screen.width * 0.5f, Screen.height * 0.5f)), Is.False);

            demo.ReturnToBayRidge();
            Assert.That(demo.InSolarSystem, Is.False);
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InGlobalRegion, Is.False);
            yield return new ExitPlayMode();
        }

        [UnityTest]
        public IEnumerator ContinuousZoomTransitionsAcrossAllScales()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            demo.Orbit.SetView(demo.Orbit.Target, 560f, 25f, 60f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InPlanetGlobe, Is.True);

            demo.Orbit.SetView(Vector3.zero, 240f, 25f, 25f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InSolarSystem, Is.True);

            demo.Orbit.SetView(Vector3.zero, 38f, 25f, 35f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InPlanetGlobe, Is.True);

            demo.Orbit.SetView(Vector3.zero, 52f, 25f, 25f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InSolarSystem, Is.False);
            yield return new ExitPlayMode();
        }

        [Test]
        public void ProceduralUvSphereHasUnitDiameterAndValidAttributes()
        {
            var mesh = ProceduralSpaceVisuals.CreateUvSphereMesh();
            try
            {
                Assert.That(mesh.vertexCount, Is.GreaterThan(0));
                Assert.That(mesh.normals.Length, Is.EqualTo(mesh.vertexCount));
                Assert.That(mesh.uv.Length, Is.EqualTo(mesh.vertexCount));
                Assert.That(mesh.triangles.Length, Is.GreaterThan(0));
                Assert.That(mesh.bounds.extents.magnitude, Is.GreaterThan(0.75f).And.LessThan(1.0f));
                Assert.That(Mathf.Abs(mesh.bounds.extents.x - 0.5f), Is.LessThan(0.02f));
                Assert.That(Mathf.Abs(mesh.bounds.extents.y - 0.5f), Is.LessThan(0.02f));
            }
            finally
            {
                Object.DestroyImmediate(mesh);
            }
        }

        [UnityTest]
        public IEnumerator StepScaleOutInAndSolarClampWorkAcrossScales()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            demo.StepScaleOut();
            Assert.That(demo.InPlanetGlobe, Is.True);

            demo.StepScaleOut();
            Assert.That(demo.InSolarSystem, Is.True);

            demo.Orbit.SetView(Vector3.zero, 400f, 25f, 35f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.Orbit.Distance, Is.LessThanOrEqualTo(240.01f));

            demo.StepScaleIn();
            Assert.That(demo.InPlanetGlobe, Is.True);

            demo.StepScaleIn();
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InSolarSystem, Is.False);
            yield return new ExitPlayMode();
        }
    }
}
