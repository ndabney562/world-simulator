using NUnit.Framework;
using WorldSim.Providers;

namespace WorldSim.Tests.EditMode
{
    /// <summary>Street camera ground alignment: pure rules of CesiumEarthBackdrop (no Cesium token or streaming needed).</summary>
    public sealed class StreetGroundTests
    {
        [Test]
        public void StreetRealignWaitsUntilTheResidentHasMovedFarEnough()
        {
            Assert.That(CesiumEarthBackdrop.StreetRealignNeeded(false,0,0,0,0),Is.True,"first sample is always needed");
            Assert.That(CesiumEarthBackdrop.StreetRealignNeeded(true,10,10,12,11),Is.False);
            Assert.That(CesiumEarthBackdrop.StreetRealignNeeded(true,10,10,10+CesiumEarthBackdrop.StreetRealignMinMoveMeters,10),Is.True);
            Assert.That(CesiumEarthBackdrop.StreetRealignNeeded(true,0,0,-5,-5),Is.True,"direction does not matter");
        }
        [Test]
        public void StreetGroundKeepsTheThreeTryFallbackOfTheOriginAlignment()
        {
            Assert.That(CesiumEarthBackdrop.StreetAlignFailureIsFinal(CesiumEarthBackdrop.MaxAlignAttempts-1),Is.False);
            Assert.That(CesiumEarthBackdrop.StreetAlignFailureIsFinal(CesiumEarthBackdrop.MaxAlignAttempts),Is.True);
            Assert.That(CesiumEarthBackdrop.MaxAlignAttempts,Is.EqualTo(3));
        }
        [Test]
        public void StreetGroundSampleMustBeFiniteAndCloseToTheOriginGround()
        {
            Assert.That(CesiumEarthBackdrop.StreetGroundPlausible(52.0,40.0),Is.True);
            Assert.That(CesiumEarthBackdrop.StreetGroundPlausible(40.0+CesiumEarthBackdrop.StreetGroundMaxOffsetMeters+1,40.0),Is.False);
            Assert.That(CesiumEarthBackdrop.StreetGroundPlausible(double.NaN,40.0),Is.False);
            Assert.That(CesiumEarthBackdrop.StreetGroundPlausible(double.PositiveInfinity,40.0),Is.False);
        }
        [Test]
        public void GroundGlidesAtABoundedRateAndNeverOvershoots()
        {
            double h=CesiumEarthBackdrop.GlideHeight(30.0,18.0,0.5);
            Assert.That(h,Is.EqualTo(30.0-CesiumEarthBackdrop.StreetGroundGlideMetersPerSecond*0.5).Within(1e-9));
            Assert.That(CesiumEarthBackdrop.GlideHeight(18.5,18.0,0.5),Is.EqualTo(18.0));
            Assert.That(CesiumEarthBackdrop.GlideHeight(10.0,18.0,0.1),Is.GreaterThan(10.0).And.LessThan(18.0));
            Assert.That(CesiumEarthBackdrop.GlideHeight(10.0,18.0,0.0),Is.EqualTo(10.0));
        }
    }
}
