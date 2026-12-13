using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace WorldSim.Rendering
{
    public enum CosmicTier { None, MicroPathogen, MilkyWay, ObservableUniverse }

    /// <summary>
    /// Renders procedural Milky Way (10^21 m) and Observable Universe (10^26 m) cosmic scales
    /// with zero per-frame managed allocations.
    /// </summary>
    public sealed class CosmicScaleView : IDisposable
    {
        const int GalaxyArmStars = 360;
        const int GalaxyCoreStars = 120;
        const int WebNodeCount = 240;
        const int WebFilamentCount = 120;
        const int VirusCount = 36;
        const int SpikesPerVirus = 6;
        const int VirusSpikeCount = VirusCount * SpikesPerVirus;
        const int CellCount = 48;

        readonly Vector3[] galaxyArmBase = new Vector3[GalaxyArmStars];
        readonly float[] galaxyArmScale = new float[GalaxyArmStars];
        readonly Matrix4x4[] galaxyArmMatrices = new Matrix4x4[GalaxyArmStars];

        readonly Vector3[] galaxyCoreBase = new Vector3[GalaxyCoreStars];
        readonly float[] galaxyCoreScale = new float[GalaxyCoreStars];
        readonly Matrix4x4[] galaxyCoreMatrices = new Matrix4x4[GalaxyCoreStars];

        readonly Matrix4x4[] bulgeMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] solarMarkerMatrix = new Matrix4x4[1];

        readonly Vector3[] webNodeBase = new Vector3[WebNodeCount];
        readonly float[] webNodeScale = new float[WebNodeCount];
        readonly Matrix4x4[] webNodeMatrices = new Matrix4x4[WebNodeCount];

        readonly Vector3[] webFilamentBase = new Vector3[WebFilamentCount];
        readonly Vector3[] webFilamentScale = new Vector3[WebFilamentCount];
        readonly Quaternion[] webFilamentRot = new Quaternion[WebFilamentCount];
        readonly Matrix4x4[] webFilamentMatrices = new Matrix4x4[WebFilamentCount];

        readonly Matrix4x4[] localGroupMatrix = new Matrix4x4[1];

        readonly Vector3[] virusBase = new Vector3[VirusCount];
        readonly float[] virusScale = new float[VirusCount];
        readonly Matrix4x4[] virusMatrices = new Matrix4x4[VirusCount];
        readonly Matrix4x4[] virusSpikeMatrices = new Matrix4x4[VirusSpikeCount];

        readonly Vector3[] cellBase = new Vector3[CellCount];
        readonly Quaternion[] cellRot = new Quaternion[CellCount];
        readonly float[] cellScale = new float[CellCount];
        readonly Matrix4x4[] cellMatrices = new Matrix4x4[CellCount];

        static readonly int TimeSecId = Shader.PropertyToID("_TimeSec");

        float rotAngle;
        float animTime;

        public CosmicTier Tier { get; private set; }

        /// <summary>
        /// Share of people infected (0..1) in the world or city the player zoomed in from; the micro tier shows
        /// more virus particles the higher it is (ADR 0043). Set by SliceDemo before the scale switch.
        /// </summary>
        public float InfectionPrevalence { get; set; }

        /// <summary>Virus particles the micro tier draws right now.</summary>
        public int VisibleViruses => VisibleVirusCount(InfectionPrevalence);

        /// <summary>
        /// Virus particles for an infected share <paramref name="prevalence"/>: 4 with no outbreak, rising with the
        /// square root so early spread is visible, and all 36 once 5% of people are sick. Pure.
        /// </summary>
        public static int VisibleVirusCount(float prevalence)
        {
            float p = Mathf.Clamp01(float.IsNaN(prevalence) ? 0f : prevalence * 20f);
            return Mathf.Clamp(4 + Mathf.RoundToInt(32f * Mathf.Sqrt(p)), 4, VirusCount);
        }
        public bool Active => Tier != CosmicTier.None;
        public string DisplayName => Tier == CosmicTier.MicroPathogen ? "Pathogen & Cells (100 nm)" : Tier == CosmicTier.MilkyWay ? "Milky Way Galaxy" : Tier == CosmicTier.ObservableUniverse ? "Observable Universe" : "";

        public void Load(CosmicTier tier)
        {
            Tier = tier;
            rotAngle = 0f;
            if (tier == CosmicTier.MicroPathogen) BuildMicroPathogen();
            else if (tier == CosmicTier.MilkyWay) BuildMilkyWay();
            else if (tier == CosmicTier.ObservableUniverse) BuildObservableUniverse();
        }

        public void Unload()
        {
            Tier = CosmicTier.None;
        }

        public void Dispose()
        {
            Unload();
        }

        void BuildMicroPathogen()
        {
            var rng = new System.Random(100107);
            for (int i = 0; i < CellCount; i++)
            {
                float r = 18f + (float)Math.Pow(rng.NextDouble(), 0.7) * 78f;
                float theta = (float)(rng.NextDouble() * Math.PI * 2.0);
                float phi = Mathf.Acos(2f * (float)rng.NextDouble() - 1f);
                float sinPhi = Mathf.Sin(phi);
                cellBase[i] = new Vector3(r * sinPhi * Mathf.Cos(theta), r * Mathf.Cos(phi) * 0.7f, r * sinPhi * Mathf.Sin(theta));
                cellRot[i] = Quaternion.Euler((float)rng.NextDouble() * 180f, (float)rng.NextDouble() * 360f, (float)rng.NextDouble() * 180f);
                cellScale[i] = 5.5f + (float)rng.NextDouble() * 4.5f;
            }
            for (int i = 0; i < VirusCount; i++)
            {
                float r = 8f + (float)Math.Pow(rng.NextDouble(), 0.7) * 68f;
                float theta = (float)(rng.NextDouble() * Math.PI * 2.0);
                float phi = Mathf.Acos(2f * (float)rng.NextDouble() - 1f);
                float sinPhi = Mathf.Sin(phi);
                virusBase[i] = new Vector3(r * sinPhi * Mathf.Cos(theta), r * Mathf.Cos(phi) * 0.7f, r * sinPhi * Mathf.Sin(theta));
                virusScale[i] = 2.6f + (float)rng.NextDouble() * 2.0f;
            }
            UpdateRotatedMatrices();
        }

        void BuildMilkyWay()
        {
            var rng = new System.Random(202612);
            for (int i = 0; i < GalaxyCoreStars; i++)
            {
                float r = (float)Math.Pow(rng.NextDouble(), 0.7) * 26f;
                float ang = (float)(rng.NextDouble() * Math.PI * 2.0);
                float y = ((float)rng.NextDouble() - 0.5f) * (6f * (1f - r / 30f));
                galaxyCoreBase[i] = new Vector3(Mathf.Cos(ang) * r, y, Mathf.Sin(ang) * r);
                galaxyCoreScale[i] = 0.75f + (float)rng.NextDouble() * 1.1f;
            }
            for (int i = 0; i < GalaxyArmStars; i++)
            {
                int arm = i % 4;
                float u = (i / (float)GalaxyArmStars);
                float r = 14f + u * 88f;
                float spiral = arm * (Mathf.PI * 0.5f) + u * 4.4f + ((float)rng.NextDouble() - 0.5f) * 0.48f;
                float spread = ((float)rng.NextDouble() - 0.5f) * (4f + u * 6f);
                float y = ((float)rng.NextDouble() - 0.5f) * (2.6f * (1f - u * 0.65f));
                galaxyArmBase[i] = new Vector3(
                    Mathf.Cos(spiral) * r + spread * 0.5f,
                    y,
                    Mathf.Sin(spiral) * r + spread * 0.5f);
                galaxyArmScale[i] = 0.55f + (float)rng.NextDouble() * 1.05f;
            }
            UpdateRotatedMatrices();
        }

        void BuildObservableUniverse()
        {
            var rng = new System.Random(930000);
            for (int i = 0; i < WebNodeCount; i++)
            {
                float theta = (float)(rng.NextDouble() * Math.PI * 2.0);
                float phi = Mathf.Acos(2f * (float)rng.NextDouble() - 1f);
                float r = 18f + (float)Math.Pow(rng.NextDouble(), 0.65) * 92f;
                // Quantize slightly toward filament sheets for cosmic-web structure.
                float sinPhi = Mathf.Sin(phi);
                Vector3 p = new Vector3(r * sinPhi * Mathf.Cos(theta), r * Mathf.Cos(phi) * 0.78f, r * sinPhi * Mathf.Sin(theta));
                webNodeBase[i] = p;
                webNodeScale[i] = 0.9f + (float)rng.NextDouble() * 1.9f;
            }
            for (int i = 0; i < WebFilamentCount; i++)
            {
                int a = (i * 7) % WebNodeCount;
                int b = (i * 13 + 5) % WebNodeCount;
                Vector3 pa = webNodeBase[a];
                Vector3 pb = webNodeBase[b];
                Vector3 mid = (pa + pb) * 0.5f;
                Vector3 diff = pb - pa;
                float len = Mathf.Clamp(diff.magnitude, 2f, 52f);
                webFilamentBase[i] = mid;
                webFilamentScale[i] = new Vector3(0.45f, 0.45f, len);
                webFilamentRot[i] = diff.sqrMagnitude > 0.01f ? Quaternion.LookRotation(diff.normalized, Vector3.up) : Quaternion.identity;
            }
            UpdateRotatedMatrices();
        }

        void UpdateRotatedMatrices()
        {
            Quaternion spin = Quaternion.Euler(0f, rotAngle, 0f);
            if (Tier == CosmicTier.MicroPathogen)
            {
                for (int i = 0; i < CellCount; i++)
                {
                    Vector3 p = spin * cellBase[i];
                    float s = cellScale[i];
                    cellMatrices[i] = Matrix4x4.TRS(p, spin * cellRot[i], new Vector3(s, s * 0.34f, s));
                }
                int sIdx = 0;
                int shown = VisibleViruses;
                for (int i = 0; i < shown; i++)
                {
                    Vector3 p = spin * virusBase[i];
                    float s = virusScale[i];
                    virusMatrices[i] = Matrix4x4.TRS(p, spin, Vector3.one * s);
                    float spLen = s * 0.72f;
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p + spin * Vector3.up * (s * 0.52f), spin, new Vector3(0.24f, spLen, 0.24f));
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p - spin * Vector3.up * (s * 0.52f), spin, new Vector3(0.24f, spLen, 0.24f));
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p + spin * Vector3.right * (s * 0.52f), spin * Quaternion.Euler(0f, 0f, 90f), new Vector3(0.24f, spLen, 0.24f));
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p - spin * Vector3.right * (s * 0.52f), spin * Quaternion.Euler(0f, 0f, 90f), new Vector3(0.24f, spLen, 0.24f));
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p + spin * Vector3.forward * (s * 0.52f), spin * Quaternion.Euler(90f, 0f, 0f), new Vector3(0.24f, spLen, 0.24f));
                    virusSpikeMatrices[sIdx++] = Matrix4x4.TRS(p - spin * Vector3.forward * (s * 0.52f), spin * Quaternion.Euler(90f, 0f, 0f), new Vector3(0.24f, spLen, 0.24f));
                }
            }
            else if (Tier == CosmicTier.MilkyWay)
            {
                bulgeMatrix[0] = Matrix4x4.TRS(Vector3.zero, spin, new Vector3(16f, 6.5f, 16f));
                Vector3 sunPos = spin * new Vector3(48f, 0.8f, 12f);
                solarMarkerMatrix[0] = Matrix4x4.TRS(sunPos, Quaternion.identity, Vector3.one * 3.2f);
                for (int i = 0; i < GalaxyCoreStars; i++)
                    galaxyCoreMatrices[i] = Matrix4x4.TRS(spin * galaxyCoreBase[i], Quaternion.identity, Vector3.one * galaxyCoreScale[i]);
                for (int i = 0; i < GalaxyArmStars; i++)
                    galaxyArmMatrices[i] = Matrix4x4.TRS(spin * galaxyArmBase[i], Quaternion.identity, Vector3.one * galaxyArmScale[i]);
            }
            else if (Tier == CosmicTier.ObservableUniverse)
            {
                localGroupMatrix[0] = Matrix4x4.TRS(Vector3.zero, spin, Vector3.one * 4.2f);
                for (int i = 0; i < WebNodeCount; i++)
                    webNodeMatrices[i] = Matrix4x4.TRS(spin * webNodeBase[i], Quaternion.identity, Vector3.one * webNodeScale[i]);
                for (int i = 0; i < WebFilamentCount; i++)
                    webFilamentMatrices[i] = Matrix4x4.TRS(spin * webFilamentBase[i], spin * webFilamentRot[i], webFilamentScale[i]);
            }
        }

        public void TickAndDraw(
            uint scale, float dt, Bounds drawBounds,
            Mesh sphereMesh, Mesh barMesh,
            Material coreMat, Material armMat,
            Material webNodeMat, Material webFilamentMat,
            Material markerMat, Material starMat, Matrix4x4[] starMatrices)
        {
            if (Tier == CosmicTier.None) return;
            if (dt > 0f)
            {
                animTime += dt;
                rotAngle = Mathf.Repeat(rotAngle + dt * (scale > 0 ? 4.0f : 0.8f), 360f);
                UpdateRotatedMatrices();
            }
            if (coreMat != null && coreMat.HasProperty(TimeSecId)) coreMat.SetFloat(TimeSecId, animTime);
            if (armMat != null && armMat.HasProperty(TimeSecId)) armMat.SetFloat(TimeSecId, animTime);
            if (webNodeMat != null && webNodeMat.HasProperty(TimeSecId)) webNodeMat.SetFloat(TimeSecId, animTime);
            if (webFilamentMat != null && webFilamentMat.HasProperty(TimeSecId)) webFilamentMat.SetFloat(TimeSecId, animTime);
            if (Tier != CosmicTier.MicroPathogen && barMesh != null && starMat != null && starMatrices != null && starMatrices.Length > 0)
            {
                var sp = new RenderParams(starMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(sp, barMesh, 0, starMatrices, starMatrices.Length);
            }
            if (sphereMesh == null) return;

            if (Tier == CosmicTier.MicroPathogen)
            {
                if (coreMat != null)
                {
                    var cp = new RenderParams(coreMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(cp, sphereMesh, 0, cellMatrices, CellCount);
                }
                if (armMat != null)
                {
                    var vp = new RenderParams(armMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    int shown = VisibleViruses;
                    Graphics.RenderMeshInstanced(vp, sphereMesh, 0, virusMatrices, shown);
                    if (barMesh != null)
                        Graphics.RenderMeshInstanced(vp, barMesh, 0, virusSpikeMatrices, shown * SpikesPerVirus);
                }
            }
            else if (Tier == CosmicTier.MilkyWay)
            {
                if (coreMat != null)
                {
                    var bp = new RenderParams(coreMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(bp, sphereMesh, 0, bulgeMatrix, 1);
                    Graphics.RenderMeshInstanced(bp, sphereMesh, 0, galaxyCoreMatrices, GalaxyCoreStars);
                }
                if (armMat != null)
                {
                    var ap = new RenderParams(armMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(ap, sphereMesh, 0, galaxyArmMatrices, GalaxyArmStars);
                }
                if (markerMat != null)
                {
                    var mp = new RenderParams(markerMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(mp, sphereMesh, 0, solarMarkerMatrix, 1);
                }
            }
            else if (Tier == CosmicTier.ObservableUniverse)
            {
                if (barMesh != null && webFilamentMat != null)
                {
                    var fp = new RenderParams(webFilamentMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(fp, barMesh, 0, webFilamentMatrices, WebFilamentCount);
                }
                if (webNodeMat != null)
                {
                    var np = new RenderParams(webNodeMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(np, sphereMesh, 0, webNodeMatrices, WebNodeCount);
                }
                if (markerMat != null)
                {
                    var mp = new RenderParams(markerMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(mp, sphereMesh, 0, localGroupMatrix, 1);
                }
            }
        }
    }
}
