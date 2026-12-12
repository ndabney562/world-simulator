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
            Assert.That(demo.InspectScreenPoint(new Vector2(Screen.width * 0.5f, Screen.height * 0.5f)), Is.True);
            Assert.That(demo.ActiveSolar.SelectedBodyId, Is.EqualTo(0u));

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

            demo.StepScaleOut();
            Assert.That(demo.InCosmicScale, Is.True);
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.MilkyWay));

            demo.StepScaleOut();
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.ObservableUniverse));

            demo.StepScaleIn();
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.MilkyWay));

            demo.StepScaleIn();
            Assert.That(demo.InSolarSystem, Is.True);

            demo.StepScaleIn();
            Assert.That(demo.InPlanetGlobe, Is.True);

            demo.StepScaleIn();
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.InSolarSystem, Is.False);
            Assert.That(demo.InCosmicScale, Is.False);
            yield return new ExitPlayMode();
        }

        [Test]
        public void SolarSystemTryPickBodySelectsSunAndRejectsEmptySpace()
        {
            using var view = new SolarSystemView();
            view.Load(42UL, 0L);
            Assert.That(view.BodyCount, Is.EqualTo(10));

            // Sun is at origin; aim directly at origin from z = -50
            Assert.That(view.TryPickBody(new Ray(new Vector3(0f, 0f, -50f), Vector3.forward), out var sun), Is.True);
            Assert.That(sun.Id, Is.EqualTo(0u));
            Assert.That(view.SelectedBodyId, Is.EqualTo(0u));

            // Empty space far off-plane
            Assert.That(view.TryPickBody(new Ray(new Vector3(0f, 500f, 0f), Vector3.up), out _), Is.False);

            // Pulse and draw with highlight material do not throw
            var mat = ProceduralSpaceVisuals.CreateUnlitMaterial("TestHighlight", Color.yellow, true);
            var ring = ProceduralSpaceVisuals.CreateRingMesh(0.95f, 1.05f, 32);
            var sphere = ProceduralSpaceVisuals.CreateUvSphereMesh(12, 8, 0.5f);
            try
            {
                Assert.That(view.ApplyIntervention(1u, 6), Is.GreaterThan(0UL));
                view.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 2400f), sphere, new[] { mat }, ring, mat, ring, mat, sphere, mat, null, mat);
            }
            finally
            {
                Object.DestroyImmediate(mat);
                Object.DestroyImmediate(ring);
                Object.DestroyImmediate(sphere);
            }
        }

        [Test]
        public void PlanetGlobeAutoFocusesSelectedCitiesAndCreatesTransparentAtmosphere()
        {
            using var globe = new PlanetGlobeView();
            globe.Load(7UL, 0L);
            // Verify all 12 global cities (including southern hemisphere) autofocus within cone.
            for (int c = 0; c < globe.CityCount; c++)
            {
                Assert.That(globe.TryGetSelectedCityAngles(out float yaw, out float pitch), Is.True);
                var city = globe.SelectedCity;
                float lat = (float)(city.LatDeg * System.Math.PI / 180.0);
                float lon = (float)(city.LonDeg * System.Math.PI / 180.0);
                Vector3 expectedNormal = new Vector3(Mathf.Cos(lat) * Mathf.Sin(lon), Mathf.Sin(lat), Mathf.Cos(lat) * Mathf.Cos(lon));
                Vector3 camDir = Quaternion.Euler(pitch, yaw, 0f) * Vector3.back;
                Assert.That(Vector3.Dot(camDir.normalized, expectedNormal.normalized), Is.GreaterThan(0.85f));
                globe.CycleSelectedCity();
            }

            var atmo = ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("TestAtmo", new Color(0.3f, 0.6f, 1f, 0.16f), true);
            try
            {
                Assert.That(atmo.renderQueue, Is.EqualTo((int)UnityEngine.Rendering.RenderQueue.Transparent));
            }
            finally
            {
                Object.DestroyImmediate(atmo);
            }
        }

        [Test]
        public void EarthIs1024AndPlanetaryTexturesAre128x64()
        {
            var earth = ProceduralSpaceVisuals.CreateEarthTexture();
            var mars = ProceduralSpaceVisuals.CreateMarsTexture();
            var moon = ProceduralSpaceVisuals.CreateMoonTexture();
            var venus = ProceduralSpaceVisuals.CreateVenusTexture();
            var neptune = ProceduralSpaceVisuals.CreateNeptuneTexture();
            try
            {
                Assert.That(earth.width, Is.EqualTo(1024));
                Assert.That(earth.height, Is.EqualTo(512));
                foreach (var tex in new[] { mars, moon, venus, neptune })
                {
                    Assert.That(tex, Is.Not.Null);
                    Assert.That(tex.width, Is.EqualTo(128));
                    Assert.That(tex.height, Is.EqualTo(64));
                }
            }
            finally
            {
                Object.DestroyImmediate(earth);
                Object.DestroyImmediate(mars);
                Object.DestroyImmediate(moon);
                Object.DestroyImmediate(venus);
                Object.DestroyImmediate(neptune);
            }
        }

        [Test]
        public void OfflineTexturesLoadFromResourcesWithExpectedDimensions()
        {
            var earth = ProceduralSpaceVisuals.LoadOrCreateEarthTexture();
            var mars = ProceduralSpaceVisuals.LoadOrCreateMarsTexture();
            var moon = ProceduralSpaceVisuals.LoadOrCreateMoonTexture();
            var venus = ProceduralSpaceVisuals.LoadOrCreateVenusTexture();
            var jupiter = ProceduralSpaceVisuals.LoadOrCreateJupiterTexture();
            var saturn = ProceduralSpaceVisuals.LoadOrCreateSaturnTexture();
            var neptune = ProceduralSpaceVisuals.LoadOrCreateNeptuneTexture();
            var brownstone = ProceduralSpaceVisuals.LoadOrCreateFacadeTexture(false, ProceduralSpaceVisuals.CreateMarsTexture);
            var commercial = ProceduralSpaceVisuals.LoadOrCreateFacadeTexture(true, ProceduralSpaceVisuals.CreateMarsTexture);

            Assert.That(earth, Is.Not.Null);
            Assert.That(earth.width, Is.EqualTo(2048));
            Assert.That(earth.height, Is.EqualTo(1024));

            foreach (var tex in new[] { mars, moon, venus, jupiter, saturn, neptune })
            {
                Assert.That(tex, Is.Not.Null);
                Assert.That(tex.width, Is.EqualTo(1024));
                Assert.That(tex.height, Is.EqualTo(512));
            }

            foreach (var facade in new[] { brownstone, commercial })
            {
                Assert.That(facade, Is.Not.Null);
                Assert.That(facade.width, Is.EqualTo(1024));
                Assert.That(facade.height, Is.EqualTo(1024));
            }

            Assert.That(ProceduralSpaceVisuals.TryLoadOfflineTexture("does_not_exist"), Is.Null);
        }

        [Test]
        public void PlanetAndSolarExposeNonZeroWorldPositionsForFloatingLabels()
        {
            using var globe = new PlanetGlobeView();
            globe.Load(7UL, 0L);
            Assert.That(globe.GetCityWorldPosition(0).magnitude, Is.GreaterThan(PlanetGlobeView.GlobeRadius));

            using var solar = new SolarSystemView();
            solar.Load(7UL, 0L);
            Assert.That(solar.GetBodyWorldPosition(3).magnitude, Is.GreaterThan(0f));
        }

        [Test]
        public void ScenarioCyclingAndCrisisChainEscalateDeterministically()
        {
            var go = new GameObject("Scenario test");
            try
            {
                var demo = go.AddComponent<SliceDemo>();
                Assert.That(demo.ActiveScenario, Is.EqualTo(WorldScenario.Sandbox));
                Assert.That(demo.ScenarioLabel, Is.EqualTo("Sandbox"));

                Assert.That(demo.CycleScenario(), Is.EqualTo(WorldScenario.HeatwaveCrisis));
                Assert.That(demo.ScenarioLabel, Is.EqualTo("Heatwave"));
                Assert.That(demo.CrisisEscalated, Is.False);

                demo.EvaluateCrisisChain(-5, false);
                Assert.That(demo.CrisisEscalated, Is.False);

                demo.EvaluateCrisisChain(-12, true);
                Assert.That(demo.CrisisEscalated, Is.True);

                Assert.That(demo.CycleScenario(), Is.EqualTo(WorldScenario.PandemicContainment));
                Assert.That(demo.CrisisEscalated, Is.False);
                Assert.That(demo.CycleScenario(), Is.EqualTo(WorldScenario.GoldenAge));
                Assert.That(demo.CycleScenario(), Is.EqualTo(WorldScenario.Sandbox));
            }
            finally
            {
                Object.DestroyImmediate(go);
            }
        }

        [UnityTest]
        public IEnumerator LogarithmicScaleSliderCrossfadesAcrossAllScales()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var demo = Object.FindFirstObjectByType<SliceDemo>();
            Assert.That(demo, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;

            Assert.That(SliceDemo.FormatScaleReadout(2.2f, "Bay Ridge, NYC"), Is.EqualTo("10^2.2 m · Bay Ridge, NYC"));
            demo.SetScaleLogMeters(3.2f);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(3.2f).Within(0.05f));

            demo.SetScaleLogMeters(4.0f);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(4.0f).Within(0.05f));

            demo.SetScaleLogMeters(7.1f);
            Assert.That(demo.InPlanetGlobe, Is.True);
            Assert.That(demo.ScaleCrossfadeAlpha, Is.GreaterThan(0f));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(7.1f).Within(0.05f));

            demo.SetScaleLogMeters(11.0f);
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(11.0f).Within(0.05f));
            yield return null;
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(11.0f).Within(0.05f));
            demo.ZoomStep(1.15f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleLogMeters, Is.GreaterThan(11.0f));

            demo.SetScaleLogMeters(11.0f);
            demo.ZoomStep(0.85f);
            demo.StepScaleTransitions(true);
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(10.93f).Within(0.05f));

            demo.SetScaleLogMeters(15.0f);
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(15.0f).Within(0.05f));

            demo.SetScaleLogMeters(-1.0f);
            Assert.That(demo.InCosmicScale, Is.True);
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.MicroPathogen));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(-1.0f).Within(0.05f));

            demo.SetScaleLogMeters(11.8f);
            Assert.That(demo.InSolarSystem, Is.True);
            Assert.That(demo.ScaleCrossfadeAlpha, Is.GreaterThan(0f));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(11.8f).Within(0.05f));

            demo.SetScaleLogMeters(21.0f);
            Assert.That(demo.InCosmicScale, Is.True);
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.MilkyWay));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(21.0f).Within(0.05f));

            demo.SetScaleLogMeters(26.0f);
            Assert.That(demo.InCosmicScale, Is.True);
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.ObservableUniverse));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(26.0f).Within(0.05f));

            demo.SetScaleLogMeters(-6.5f);
            Assert.That(demo.InCosmicScale, Is.True);
            Assert.That(demo.ActiveCosmic.Tier, Is.EqualTo(CosmicTier.MicroPathogen));
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(-6.5f).Within(0.05f));

            demo.SetScaleLogMeters(2.0f);
            Assert.That(demo.InCosmicScale, Is.False);
            Assert.That(demo.InSolarSystem, Is.False);
            Assert.That(demo.InPlanetGlobe, Is.False);
            Assert.That(demo.ScaleLogMeters, Is.EqualTo(2.0f).Within(0.05f));
            yield return new ExitPlayMode();
        }

        [Test]
        public void CosmicScaleViewRendersMilkyWayAndUniverseZeroGc()
        {
            using var cosmic = new CosmicScaleView();
            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            var bar = Mesh.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            var shader = Shader.Find("Universal Render Pipeline/Unlit");
            if (sphere != null && bar != null && shader != null)
            {
                var mat = new Material(shader) { enableInstancing = true };
                var stars = new[] { Matrix4x4.identity };
                foreach (var tier in new[] { CosmicTier.MicroPathogen, CosmicTier.MilkyWay, CosmicTier.ObservableUniverse })
                {
                    cosmic.Load(tier);
                    Assert.That(cosmic.Active, Is.True);
                    cosmic.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                        sphere, bar, mat, mat, mat, mat, mat, mat, stars);
                    long before = System.GC.GetAllocatedBytesForCurrentThread();
                    cosmic.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                        sphere, bar, mat, mat, mat, mat, mat, mat, stars);
                    Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                }
                Object.DestroyImmediate(mat);
                Object.DestroyImmediate(bar);
            }
        }

        [Test]
        public void PlanetGlobeTracksPandemicCureAndDrawsZeroGcWithCloudsAndHazards()
        {
            using var globe = new PlanetGlobeView();
            globe.Load(71449UL, 0L);
            Assert.That(globe.CureProgressPct, Is.Zero);
            globe.ApplyIntervention(2, 45);
            Assert.That(globe.InfectedCityCount, Is.GreaterThanOrEqualTo(1));
            Assert.That(globe.CureProgressPct, Is.InRange(1f, 99f));

            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            var shader = Shader.Find("Universal Render Pipeline/Unlit");
            if (sphere != null && shader != null)
            {
                var mat = new Material(shader) { enableInstancing = true };
                var stars = new[] { Matrix4x4.identity };
                globe.TickAndDraw(1u, 1.0f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    sphere, mat, sphere, mat, mat, mat, mat, mat, stars, sphere, mat, mat, mat, mat);
                Assert.That(globe.CureProgressPct, Is.InRange(1f, 99f));

                long before = System.GC.GetAllocatedBytesForCurrentThread();
                globe.TickAndDraw(0u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    sphere, mat, sphere, mat, mat, mat, mat, mat, stars, sphere, mat, mat, mat, mat);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                Object.DestroyImmediate(mat);
            }
        }

        [Test]
        public void CustomEarthShadersLoadAndRenderZeroGc()
        {
            var surf = Resources.Load<Shader>("WorldSimShaders/EarthSurface");
            var atmos = Resources.Load<Shader>("WorldSimShaders/EarthAtmosphere");
            var clouds = Resources.Load<Shader>("WorldSimShaders/EarthClouds");
            Assert.That(surf, Is.Not.Null);
            Assert.That(atmos, Is.Not.Null);
            Assert.That(clouds, Is.Not.Null);
            Assert.That(surf.isSupported, Is.True);
            Assert.That(atmos.isSupported, Is.True);
            Assert.That(clouds.isSupported, Is.True);

            using var globe = new PlanetGlobeView();
            globe.Load(71449UL, 0L);
            globe.ApplyIntervention(2, 45);
            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            if (sphere != null)
            {
                var surfMat = new Material(surf) { enableInstancing = true };
                var atmosMat = new Material(atmos) { enableInstancing = true };
                var cloudMat = new Material(clouds) { enableInstancing = true };
                var stars = new[] { Matrix4x4.identity };
                globe.TickAndDraw(0u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    sphere, surfMat, sphere, surfMat, surfMat, surfMat, surfMat, surfMat, stars, sphere, surfMat, atmosMat, cloudMat, surfMat);
                Assert.That(surfMat.GetInt("_HazardCount"), Is.GreaterThanOrEqualTo(1));
                long before = System.GC.GetAllocatedBytesForCurrentThread();
                globe.TickAndDraw(0u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                    sphere, surfMat, sphere, surfMat, surfMat, surfMat, surfMat, surfMat, stars, sphere, surfMat, atmosMat, cloudMat, surfMat);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                Object.DestroyImmediate(surfMat);
                Object.DestroyImmediate(atmosMat);
                Object.DestroyImmediate(cloudMat);
            }
        }

        [Test]
        public void VolumetricGlowAndMicroOrganicShadersAndScaleBenchmarksWorkZeroGc()
        {
            var glow = Resources.Load<Shader>("WorldSimShaders/VolumetricGlow");
            var micro = Resources.Load<Shader>("WorldSimShaders/MicroOrganic");
            Assert.That(glow, Is.Not.Null);
            Assert.That(micro, Is.Not.Null);
            Assert.That(glow.isSupported, Is.True);
            Assert.That(micro.isSupported, Is.True);

            int bMicro = SliceDemo.GetScaleBenchmarkBand(-6.5f);
            int bBlock = SliceDemo.GetScaleBenchmarkBand(2.2f);
            int bEarth = SliceDemo.GetScaleBenchmarkBand(7.1f);
            int bGalaxy = SliceDemo.GetScaleBenchmarkBand(21.0f);
            int bUniv = SliceDemo.GetScaleBenchmarkBand(26.0f);
            Assert.That(bMicro, Is.Not.EqualTo(bBlock));
            Assert.That(bBlock, Is.Not.EqualTo(bEarth));
            Assert.That(bGalaxy, Is.Not.EqualTo(bUniv));
            Assert.That(SliceDemo.FormatScaleBenchmark(bMicro), Does.Contain("100 nm"));
            Assert.That(SliceDemo.FormatScaleBenchmark(bUniv), Does.Contain("93 billion"));

            using var cosmic = new CosmicScaleView();
            var sphere = Resources.GetBuiltinResource<Mesh>("Sphere.fbx");
            var bar = Mesh.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            if (sphere != null && bar != null)
            {
                var glowMat = new Material(glow) { enableInstancing = true };
                var microMat = new Material(micro) { enableInstancing = true };
                var stars = new[] { Matrix4x4.identity };
                foreach (var tier in new[] { CosmicTier.MicroPathogen, CosmicTier.MilkyWay, CosmicTier.ObservableUniverse })
                {
                    cosmic.Load(tier);
                    Material cMat = tier == CosmicTier.MicroPathogen ? microMat : glowMat;
                    cosmic.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                        sphere, bar, cMat, cMat, glowMat, glowMat, glowMat, glowMat, stars);
                    long before = System.GC.GetAllocatedBytesForCurrentThread();
                    cosmic.TickAndDraw(1u, 0.016f, new Bounds(Vector3.zero, Vector3.one * 500f),
                        sphere, bar, cMat, cMat, glowMat, glowMat, glowMat, glowMat, stars);
                    Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
                }
                Object.DestroyImmediate(glowMat);
                Object.DestroyImmediate(microMat);
                Object.DestroyImmediate(bar);
            }
        }

        [Test]
        public void AtmosphericSkyAndCityBuildingShadersLoadAndUpdateZeroGc()
        {
            var skyShader = Resources.Load<Shader>("WorldSimShaders/AtmosphericSky");
            var cityShader = Resources.Load<Shader>("WorldSimShaders/CityBuilding");
            Assert.That(skyShader, Is.Not.Null);
            Assert.That(cityShader, Is.Not.Null);
            Assert.That(skyShader.isSupported, Is.True);
            Assert.That(cityShader.isSupported, Is.True);

            var lightGo = new GameObject("Pass3 Test Sun");
            var light = lightGo.AddComponent<Light>();
            light.type = LightType.Directional;
            var cityMat = new Material(cityShader) { enableInstancing = true };
            var pres = new CalendarPresentation(light);
            try
            {
                var daySky = new CalendarSky
                {
                    Flags = 1,
                    ElevationDegrees = 45.0,
                    SunEast = 0.4,
                    SunNorth = 0.2,
                    SunUp = 0.7,
                    UtcYear = 2026,
                    UtcMonth = 6,
                    UtcDay = 22,
                    UtcHour = 16,
                    ScaleTag = 1
                };
                var nightSky = new CalendarSky
                {
                    Flags = 1,
                    ElevationDegrees = -18.0,
                    SunEast = -0.5,
                    SunNorth = -0.3,
                    SunUp = -0.6,
                    UtcYear = 2026,
                    UtcMonth = 6,
                    UtcDay = 22,
                    UtcHour = 4,
                    ScaleTag = 1
                };

                pres.Apply(daySky);
                Assert.That(pres.SkyboxMaterial, Is.Not.Null);
                Assert.That(pres.NightFactor, Is.LessThan(0.05f));

                pres.Apply(nightSky);
                Assert.That(pres.NightFactor, Is.GreaterThan(0.95f));

                int sunDirId = Shader.PropertyToID("_SunDir");
                int nightId = Shader.PropertyToID("_NightFactor");
                cityMat.color = new Color(0.65f, 0.48f, 0.36f, 1f);
                Assert.That(cityMat.HasProperty(sunDirId), Is.True);
                Assert.That(cityMat.HasProperty(nightId), Is.True);

                long before = System.GC.GetAllocatedBytesForCurrentThread();
                pres.Apply(nightSky);
                cityMat.SetVector(sunDirId, new Vector4(0.3f, 0.7f, -0.5f, 0f));
                cityMat.SetFloat(nightId, pres.NightFactor);
                Assert.That(System.GC.GetAllocatedBytesForCurrentThread() - before, Is.Zero);
            }
            finally
            {
                pres.Dispose();
                Object.DestroyImmediate(cityMat);
                Object.DestroyImmediate(lightGo);
            }
        }

        [Test]
        public void OpticalScaleMathMatchesPhysicalFrustumWidthAndSpanFormatting()
        {
            const float fov = 60f;
            const float aspect = 1.6f;

            double cityWidth = SliceDemo.ComputeOpticalWidthMeters(100f, SliceDemo.CityMetersPerUnit, fov, aspect);
            Assert.That(cityWidth, Is.EqualTo(184.752).Within(1.0));

            var pairs = new (float logM, double mpu)[]
            {
                (-6.5f, SliceDemo.MicroMetersPerUnit),
                (2.0f, SliceDemo.CityMetersPerUnit),
                (3.2f, SliceDemo.CityMetersPerUnit),
                (7.1f, SliceDemo.EarthMetersPerUnit),
                (11.8f, SliceDemo.SolarMetersPerUnit),
                (21.0f, SliceDemo.GalaxyMetersPerUnit),
                (26.0f, SliceDemo.UniverseMetersPerUnit),
            };
            foreach (var p in pairs)
            {
                float dist = SliceDemo.ComputeDistanceForOpticalScale(p.logM, p.mpu, fov, aspect);
                float roundTrip = SliceDemo.ComputeOpticalScaleLogMeters(dist, p.mpu, fov, aspect);
                Assert.That(roundTrip, Is.EqualTo(p.logM).Within(0.001f));
            }

            Assert.That(SliceDemo.FormatPhysicalSpan(-6.5f), Does.EndWith(" nm"));
            Assert.That(SliceDemo.FormatPhysicalSpan(-4.5f), Does.EndWith(" µm"));
            Assert.That(SliceDemo.FormatPhysicalSpan(2.3f), Does.EndWith(" m"));
            Assert.That(SliceDemo.FormatPhysicalSpan(7.1f), Does.Contain("km"));
            Assert.That(SliceDemo.FormatPhysicalSpan(11.8f), Does.EndWith(" AU"));
            Assert.That(SliceDemo.FormatPhysicalSpan(21.0f), Does.Contain("ly"));
            Assert.That(SliceDemo.FormatPhysicalSpan(26.0f), Does.EndWith("B ly"));
            Assert.That(SliceDemo.FormatScaleReadoutWithSpan(2.3f, "Bay Ridge, NYC"), Is.EqualTo("10^2.3 m (200 m) · Bay Ridge, NYC"));
        }
    }
}
