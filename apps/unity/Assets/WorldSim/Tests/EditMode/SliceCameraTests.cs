using System;
using System.Collections;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;
using WorldSim.Bridge;
using WorldSim.Rendering;
using Object=UnityEngine.Object;

namespace WorldSim.Tests.EditMode
{
    public sealed class SliceCameraTests
    {
        static SliceGeometry Geometry()
        {
            using(var world=new NativeSlice(71449,NativeWorld.UtcToSim(2026,6,22,11,22,30))) return world.Geometry;
        }
        static void AssertFeaturedInView(Camera camera,SliceGeometry geometry)
        {
            foreach(var row in geometry.Buildings)
            {
                if(!row.Featured) continue;
                for(int i=row.FirstVertex;i<row.FirstVertex+row.VertexCount;i++)
                {
                    Vector3 viewport=camera.WorldToViewportPoint(geometry.Vertices[i]);
                    Assert.That(viewport.z,Is.GreaterThan(camera.nearClipPlane));
                    Assert.That(viewport.x,Is.InRange(0.025f,0.975f));Assert.That(viewport.y,Is.InRange(0.025f,0.975f));
                }
            }
        }
        [Test]
        public void DefaultFitShowsAllFeaturedFootprintsInPortraitAndWideAndMovedResizeKeepsPose()
        {
            var go=new GameObject("Slice fit test");
            try
            {
                var camera=go.AddComponent<Camera>();var geometry=Geometry();camera.aspect=16f/9;var orbit=new SliceCamera(camera,geometry.Bounds);
                AssertFeaturedInView(camera,geometry);orbit.Interest(out _,out double overview);Assert.That(overview,Is.Zero);
                camera.aspect=9f/16;orbit.ResizeIfNeeded();AssertFeaturedInView(camera,geometry);
                orbit.SetView(new Vector3(20,0.85f,30),12,75,20);Vector3 target=orbit.Target;float distance=orbit.Distance,yaw=orbit.Yaw,pitch=orbit.Pitch;
                camera.aspect=2.2f;orbit.ResizeIfNeeded();Assert.That(orbit.Target,Is.EqualTo(target));Assert.That(orbit.Distance,Is.EqualTo(distance));Assert.That(orbit.Yaw,Is.EqualTo(yaw));Assert.That(orbit.Pitch,Is.EqualTo(pitch));
                orbit.Reset();AssertFeaturedInView(camera,geometry);Assert.That(orbit.IsDefaultView,Is.True);
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void CameraInterestUsesExplicitDistanceLatchAndBoundedHorizonFallbackAtTenHertz()
        {
            var go=new GameObject("Slice interest test");
            try
            {
                var camera=go.AddComponent<Camera>();camera.aspect=16f/9;var orbit=new SliceCamera(camera,Geometry().Bounds);
                Assert.That(orbit.TryInterest(0,out _,out double radius),Is.True);Assert.That(radius,Is.Zero);
                foreach(var state in new[] {new Vector2(200,1),new Vector2(240,1),new Vector2(250,0),new Vector2(240,0),new Vector2(225,1)})
                {
                    orbit.SetView(Vector3.up*0.85f,state.x,25,60);orbit.Interest(out _,out radius);
                    if(state.y==0) Assert.That(radius,Is.Zero);else Assert.That(radius,Is.InRange(20,80));
                }
                orbit.SetView(Vector3.up*0.85f,100,0,8);orbit.Interest(out _,out radius);Assert.That(radius,Is.EqualTo(25).Within(0.0001));
                orbit.Reset();int sent=0;
                for(int i=0;i<100;i++) {orbit.Orbit(new Vector2(0.1f,0));if(orbit.TryInterest(1+i*0.01,out _,out _)) sent++;}
                Assert.That(sent,Is.EqualTo(10));Assert.That(orbit.TryInterest(2,out var latest,out _),Is.True);Assert.That(latest,Is.EqualTo(orbit.Target));
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void RepeatedOrbitPanZoomClampFiniteAndWarmInterestAllocatesNoManagedBytes()
        {
            var go=new GameObject("Slice bounded camera test");
            try
            {
                var camera=go.AddComponent<Camera>();camera.aspect=16f/9;var orbit=new SliceCamera(camera,Geometry().Bounds);
                for(int i=0;i<100;i++) {orbit.Orbit(new Vector2(10000,-10000));orbit.Pan(new Vector2(10000,-10000));orbit.Zoom(i%2==0?0.00001f:100000);}
                Assert.That(orbit.Distance,Is.InRange(4,1500));Assert.That(orbit.Yaw,Is.InRange(0,360));Assert.That(orbit.Pitch,Is.InRange(8,85));
                Assert.That(float.IsNaN(camera.transform.position.x)||float.IsInfinity(camera.transform.position.x),Is.False);
                Assert.Throws<ArgumentException>(()=>orbit.Zoom(float.NaN));Assert.Throws<ArgumentException>(()=>orbit.Pan(new Vector2(float.NaN,0)));
                orbit.SetView(Vector3.up*0.85f,100,25,60);for(int i=0;i<10;i++) orbit.Interest(out _,out _);
                long before=GC.GetAllocatedBytesForCurrentThread();for(int i=0;i<100;i++) orbit.Interest(out _,out _);
                Assert.That(GC.GetAllocatedBytesForCurrentThread()-before,Is.Zero);
            }
            finally {Object.DestroyImmediate(go);}
        }
        [UnityTest]
        public IEnumerator PlayCameraMovesFromOverviewToStreetAndBackWithoutLosingFeaturedFraming()
        {
            yield return new EnterPlayMode();
            var go=new GameObject("Slice play camera test");
            try
            {
                var camera=go.AddComponent<Camera>();camera.aspect=16f/9;var geometry=Geometry();var orbit=new SliceCamera(camera,geometry.Bounds);
                yield return null;orbit.Update(true);AssertFeaturedInView(camera,geometry);
                orbit.Zoom(0.01f);orbit.Pan(new Vector2(20,-15));orbit.Orbit(new Vector2(30,80));yield return null;
                Assert.That(orbit.Distance,Is.InRange(4,15));Assert.That(camera.nearClipPlane,Is.LessThan(0.1f));
                orbit.Zoom(1000);yield return null;Assert.That(orbit.Distance,Is.EqualTo(1500));orbit.Interest(out _,out double radius);Assert.That(radius,Is.Zero);
                camera.aspect=9f/16;orbit.Reset();yield return null;AssertFeaturedInView(camera,geometry);
            }
            finally {Object.DestroyImmediate(go);}
            yield return new ExitPlayMode();
        }
        static SliceCamera StreetRig(out GameObject go,out Camera camera)
        {
            go=new GameObject("Street camera test");camera=go.AddComponent<Camera>();camera.aspect=16f/9;
            return new SliceCamera(camera,new Bounds(Vector3.zero,new Vector3(100,30,100)));
        }
        [Test]
        public void StreetModeSitsLowOnTheResidentWithATightNearClip()
        {
            var orbit=StreetRig(out var go,out var camera);
            try
            {
                Vector3 foot=new Vector3(12,2.5f,-7);
                Assert.That(orbit.StreetMode,Is.False);Assert.That(camera.nearClipPlane,Is.EqualTo(SliceCamera.OverviewNearClip));
                orbit.EnterStreet(foot,40);
                Assert.That(orbit.StreetMode,Is.True);Assert.That(orbit.StreetFollowing,Is.True);
                Assert.That(orbit.Distance,Is.EqualTo(SliceCamera.StreetDistance));Assert.That(orbit.Pitch,Is.EqualTo(SliceCamera.StreetPitch));
                Assert.That(orbit.Target.y,Is.EqualTo(foot.y+SliceCamera.StreetEyeHeight).Within(0.001f));
                Assert.That(camera.nearClipPlane,Is.EqualTo(SliceCamera.StreetNearClip));
                Assert.That(camera.nearClipPlane,Is.GreaterThan(SliceCamera.OverviewNearClip));
                Assert.That(camera.nearClipPlane,Is.LessThan(SliceCamera.StreetMinDistance));
                float above=camera.transform.position.y-foot.y;
                Assert.That(above,Is.InRange(1f,6f),"street camera must be low, but above the ground");
                Vector3 view=camera.WorldToViewportPoint(foot+Vector3.up*0.85f);
                Assert.That(view.z,Is.GreaterThan(camera.nearClipPlane));Assert.That(view.x,Is.InRange(0.3f,0.7f));Assert.That(view.y,Is.InRange(0.2f,0.8f));
                // The resident's 1.7 m body fills a readable share of the frame height.
                float head=camera.WorldToViewportPoint(foot+Vector3.up*1.7f).y,feet=camera.WorldToViewportPoint(foot).y;
                Assert.That(head-feet,Is.GreaterThan(0.08f));
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void StreetFollowKeepsTheResidentCentredOnTheirOwnGroundHeightUntilThePlayerPans()
        {
            var orbit=StreetRig(out var go,out var camera);
            try
            {
                orbit.EnterStreet(new Vector3(0,0,0),10);float yaw=orbit.Yaw,distance=orbit.Distance;
                orbit.FollowStreet(new Vector3(6,1.2f,9));
                Assert.That(orbit.Target.x,Is.EqualTo(6).Within(0.001f));Assert.That(orbit.Target.z,Is.EqualTo(9).Within(0.001f));
                Assert.That(orbit.Target.y,Is.EqualTo(1.2f+SliceCamera.StreetEyeHeight).Within(0.001f),"follows slope, not a fixed height");
                Assert.That(orbit.Yaw,Is.EqualTo(yaw));Assert.That(orbit.Distance,Is.EqualTo(distance));
                orbit.Orbit(new Vector2(40,0));Assert.That(orbit.StreetFollowing,Is.True,"orbiting keeps following");
                orbit.Pan(new Vector2(30,0));Assert.That(orbit.StreetFollowing,Is.False,"panning is walking away");
                Vector3 kept=orbit.Target;orbit.FollowStreet(new Vector3(50,0,50));Assert.That(orbit.Target,Is.EqualTo(kept));
                Assert.That(orbit.StreetMode,Is.True);
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void StreetZoomStaysCloseAndResetReturnsToTheOverview()
        {
            var orbit=StreetRig(out var go,out var camera);
            try
            {
                orbit.EnterStreet(Vector3.zero,0);
                orbit.Zoom(1000);Assert.That(orbit.Distance,Is.EqualTo(SliceCamera.StreetMaxDistance));
                orbit.Zoom(0.0001f);Assert.That(orbit.Distance,Is.EqualTo(SliceCamera.StreetMinDistance));
                orbit.Reset();
                Assert.That(orbit.StreetMode,Is.False);Assert.That(orbit.StreetFollowing,Is.False);Assert.That(orbit.IsDefaultView,Is.True);
                Assert.That(camera.nearClipPlane,Is.EqualTo(SliceCamera.OverviewNearClip));Assert.That(orbit.Distance,Is.GreaterThan(SliceCamera.StreetMaxDistance));
                orbit.Interest(out _,out double radius);Assert.That(radius,Is.Zero,"overview latch is back");
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void ExitStreetRestoresNormalZoomLimitsAndNearClipWithoutMovingTheCamera()
        {
            var orbit=StreetRig(out var go,out var camera);
            try
            {
                orbit.EnterStreet(Vector3.zero,0);Vector3 target=orbit.Target;float distance=orbit.Distance;
                orbit.ExitStreet();
                Assert.That(orbit.StreetMode,Is.False);Assert.That(orbit.StreetFollowing,Is.False);
                Assert.That(camera.nearClipPlane,Is.EqualTo(SliceCamera.OverviewNearClip));
                Assert.That(orbit.Target,Is.EqualTo(target));Assert.That(orbit.Distance,Is.EqualTo(distance));
                orbit.Zoom(100);Assert.That(orbit.Distance,Is.GreaterThan(SliceCamera.StreetMaxDistance),"zoom can leave the street range again");
                Assert.That(SliceCamera.StreetMinDistance,Is.GreaterThan(5.5f),"street zoom must not trigger the microscopic scale switch");
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void StreetCameraNeverDescendsBelowTheGroundAndKeepsEnoughInterestRadius()
        {
            var orbit=StreetRig(out var go,out var camera);
            try
            {
                orbit.EnterStreet(Vector3.zero,0);orbit.Orbit(new Vector2(0,1000));
                Assert.That(orbit.Pitch,Is.GreaterThanOrEqualTo(orbit.MinPitch));
                Assert.That(camera.transform.position.y,Is.GreaterThan(0.5f));
                orbit.Interest(out var target,out double radius);Assert.That(radius,Is.InRange(20,80));Assert.That(target,Is.EqualTo(orbit.Target));
            }
            finally {Object.DestroyImmediate(go);}
        }
        [Test]
        public void PickStreetResidentPrefersWalkersThenNearestAndIgnoresIndoorResidents()
        {
            var list=new[]
            {
                new SliceResident{Id=1,Foot=new Vector3(1,0,0),Activity=2,Location=1},
                new SliceResident{Id=2,Foot=new Vector3(30,0,0),Activity=1,Location=1},
                new SliceResident{Id=3,Foot=new Vector3(2,0,0),Activity=1,Location=0},
                new SliceResident{Id=4,Foot=new Vector3(10,0,0),Activity=1,Location=1},
            };
            Assert.That(SliceDemo.PickStreetResident(list,list.Length,Vector3.zero,out var pick),Is.True);Assert.That(pick.Id,Is.EqualTo(4UL));
            Assert.That(SliceDemo.PickStreetResident(list,list.Length,new Vector3(40,0,0),out pick),Is.True);Assert.That(pick.Id,Is.EqualTo(2UL));
            list[1].Activity=2;list[3].Activity=2;Assert.That(SliceDemo.PickStreetResident(list,list.Length,Vector3.zero,out pick),Is.True);Assert.That(pick.Id,Is.EqualTo(1UL),"no walkers: nearest outdoor resident");
            Assert.That(SliceDemo.PickStreetResident(list,0,Vector3.zero,out _),Is.False);
            list[0].Location=0;list[1].Location=0;list[3].Location=0;Assert.That(SliceDemo.PickStreetResident(list,list.Length,Vector3.zero,out _),Is.False);
        }
        [Test]
        public void GlobalCityResidentsStandOnTheGroundNotInIt()
        {
            // Capsule mesh is 2 m tall around its origin: centre minus half-extent must be the ground (y = 0).
            var m=Matrix4x4.TRS(new Vector3(0,RegionRenderer.AgentHalfHeight,0),Quaternion.identity,new Vector3(0.7f,RegionRenderer.AgentHalfHeight,0.7f));
            Assert.That(m.MultiplyPoint3x4(new Vector3(0,-1,0)).y,Is.EqualTo(0f).Within(0.0001f));
        }
        [Test]
        public void EaseToWithYawAndPitchInterpolatesSmoothlyToTargetAngles()
        {
            var go=new GameObject("Slice ease angles test");
            try
            {
                var camera=go.AddComponent<Camera>();camera.aspect=16f/9;var orbit=new SliceCamera(camera,Geometry().Bounds);
                orbit.SetView(Vector3.zero,110f,20f,25f);
                orbit.EaseTo(Vector3.zero,110f,140f,45f,10.0);
                Assert.That(orbit.Easing,Is.True);
                orbit.StepEase(10.225,t=>Mathf.Clamp01((float)(t/0.45)),0.45);
                Assert.That(orbit.Easing,Is.True);
                Assert.That(orbit.Yaw,Is.EqualTo(80f).Within(0.5f));
                Assert.That(orbit.Pitch,Is.EqualTo(35f).Within(0.5f));
                orbit.StepEase(10.45,t=>Mathf.Clamp01((float)(t/0.45)),0.45);
                Assert.That(orbit.Easing,Is.False);
                Assert.That(orbit.Yaw,Is.EqualTo(140f).Within(0.1f));
                Assert.That(orbit.Pitch,Is.EqualTo(45f).Within(0.1f));
            }
            finally {Object.DestroyImmediate(go);}
        }
    }
}
