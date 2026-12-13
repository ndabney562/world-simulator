using System;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Streams and renders L4–L6 <see cref="NativePlanet"/> cities on a textured 3D Earth sphere
    /// with starfield, corridor arcs, and color-coded clickable city beacons (zero GC per frame).
    /// </summary>
    public sealed class PlanetGlobeView : IDisposable
    {
        public const float GlobeRadius = 40f;
        const int MaxCities = 16;
        const int MaxCorridorDots = 128;
        const int MaxCorridors = 32;
        const int DotsPerCorridor = 6;

        static readonly int HazardCountId = Shader.PropertyToID("_HazardCount");
        static readonly int HazardPointsId = Shader.PropertyToID("_HazardPoints");
        static readonly int TimeSecId = Shader.PropertyToID("_TimeSec");

        NativePlanet planet;
        GlobeEffects effects;
        readonly PlanetCity[] cities = new PlanetCity[MaxCities];
        readonly PlanetEvent[] events = new PlanetEvent[16];
        // Effects drain every unseen event in pages, apart from the HUD's newest-16 window (see RegionRenderer).
        readonly PlanetEvent[] effectEvents = new PlanetEvent[64];
        const int MaxEffectPages = 8;
        readonly PlanetOutbreak[] outbreak = new PlanetOutbreak[MaxCities];
        readonly PlanetCorridor[] corridors = new PlanetCorridor[MaxCorridors];
        int corridorLinks;
        readonly Vector3[] cityPositions = new Vector3[MaxCities];
        readonly Vector3[] cityNormals = new Vector3[MaxCities];
        readonly Vector4[] hazardPoints = new Vector4[MaxCities];
        int hazardUniformCount;
        readonly Matrix4x4[] selectedRingMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] pulseRingMatrix = new Matrix4x4[1];
        float pulseTimer;
        Vector3 pulseCenter;
        Quaternion pulseRot;
        readonly Matrix4x4[] playableMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] normalMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] crisisMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] corridorMatrices = new Matrix4x4[MaxCorridorDots];
        readonly Matrix4x4[] normalFlightMatrices = new Matrix4x4[MaxCorridors];
        readonly Matrix4x4[] crisisFlightMatrices = new Matrix4x4[MaxCorridors];
        readonly Matrix4x4[] hazardZoneMatrices = new Matrix4x4[MaxCities];
        readonly Matrix4x4[] globeMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] atmosphereMatrix = new Matrix4x4[1];
        readonly Matrix4x4[] cloudMatrix = new Matrix4x4[1];
        int playableCount, normalCount, crisisCount, corridorCount, normalFlightCount, crisisFlightCount, hazardZoneCount;
        float dayAccumulator, flightPhase, cloudYaw, hazardPulsePhase;

        public bool Active => planet != null;
        /// <summary>Globe-tier action visuals (ADR 0043); null until the first load.</summary>
        public GlobeEffects Effects => effects;
        public PlanetSummary LastSummary { get; private set; }
        public int CityCount { get; private set; }
        public int EventCount { get; private set; }
        public uint SelectedCityId { get; private set; } = 1;
        public int InfectedCityCount { get; private set; }
        public int CrisisCityCount { get; private set; }
        public float CureProgressPct { get; private set; }
        /// <summary>World-status meter and outbreak totals from the Rust core.</summary>
        public PlanetStatus Status { get; private set; }
        /// <summary>Cities with a disaster still unfolding.</summary>
        public int DisasterCityCount { get; private set; }
        /// <summary>Corridors an outbreak is crossing right now (one end infected, the other not).</summary>
        public int SpreadingCorridorCount { get; private set; }
        public PlanetOutbreak GetOutbreak(int index) => outbreak[index];

        public PlanetCity GetCity(int index) => cities[index];
        public PlanetEvent GetEvent(int index) => events[index];
        public Vector3 GetCityWorldPosition(int index) => cityPositions[index];
        public Vector3 GetCityNormal(int index) => cityNormals[index];

        public PlanetCity SelectedCity
        {
            get
            {
                for (int i = 0; i < CityCount; i++)
                    if (cities[i].Id == SelectedCityId) return cities[i];
                return CityCount > 0 ? cities[0] : default;
            }
        }

        public string SelectedCityName
        {
            get
            {
                for (int i = 0; i < CityCount; i++)
                    if (cities[i].Id == SelectedCityId) return cities[i].NameText();
                return CityCount > 0 ? cities[0].NameText() : "";
            }
        }

        public void Load(ulong seed, long startTimeUs)
        {
            planet?.Dispose();
            planet = NativePlanet.Create(seed, startTimeUs);
            SelectedCityId = 1;
            pulseTimer = 0f;
            dayAccumulator = 0f;
            flightPhase = 0f;
            cloudYaw = 0f;
            hazardPulsePhase = 0f;
            InfectedCityCount = 0;
            CrisisCityCount = 0;
            CureProgressPct = 0f;
            corridorLinks = planet.FillCorridors(corridors);
            effects ??= new GlobeEffects();
            effects.Reset();
            globeMatrix[0] = Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0f, -90f, 0f), Vector3.one * (GlobeRadius * 2f));
            atmosphereMatrix[0] = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, Vector3.one * (GlobeRadius * 2.09f));
            cloudMatrix[0] = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, Vector3.one * (GlobeRadius * 2.04f));
            RefreshBuffers();
        }

        public bool TryGetSelectedCityAngles(out float yaw, out float pitch)
        {
            yaw = 25f;
            pitch = 25f;
            if (planet == null || CityCount <= 0) return false;
            var city = SelectedCity;
            Vector3 n = LatLonNormal(city.LatDeg, city.LonDeg);
            yaw = Mathf.Repeat(Mathf.Atan2(-n.x, -n.z) * Mathf.Rad2Deg, 360f);
            pitch = Mathf.Clamp(Mathf.Asin(Mathf.Clamp(n.y, -0.95f, 0.95f)) * Mathf.Rad2Deg, -75f, 75f);
            return true;
        }

        public void Unload()
        {
            planet?.Dispose();
            planet = null;
            CityCount = 0;
            EventCount = 0;
            playableCount = normalCount = crisisCount = corridorCount = normalFlightCount = crisisFlightCount = hazardZoneCount = hazardUniformCount = 0;
            SelectedCityId = 1;
            pulseTimer = 0f;
            dayAccumulator = 0f;
            flightPhase = cloudYaw = hazardPulsePhase = 0f;
            InfectedCityCount = CrisisCityCount = DisasterCityCount = SpreadingCorridorCount = 0;
            Status = default;
            CureProgressPct = 0f;
            effects?.Reset();
        }

        public void FocusCity(uint cityId)
        {
            for (int i = 0; i < CityCount; i++)
            {
                if (cities[i].Id == cityId) { SelectedCityId = cityId; return; }
            }
        }

        public bool TryPickCity(Ray ray, out PlanetCity picked)
        {
            picked = default;
            if (planet == null || CityCount <= 0) return false;
            float globeNear = float.MaxValue;
            Vector3 d = ray.direction.normalized;
            float b = Vector3.Dot(ray.origin, d);
            float c = Vector3.Dot(ray.origin, ray.origin) - GlobeRadius * GlobeRadius;
            float disc = b * b - c;
            if (disc >= 0f)
            {
                float t = -b - Mathf.Sqrt(disc);
                if (t > 0f) globeNear = t;
            }
            float bestDist = float.MaxValue;
            int bestIdx = -1;
            for (int i = 0; i < CityCount; i++)
            {
                var bounds = new Bounds(cityPositions[i], Vector3.one * 5.5f);
                if (bounds.IntersectRay(ray, out float dist) && dist < globeNear && dist < bestDist)
                {
                    bestDist = dist;
                    bestIdx = i;
                }
            }
            if (bestIdx < 0) return false;
            picked = cities[bestIdx];
            SelectedCityId = picked.Id;
            return true;
        }

        public uint CycleSelectedCity()
        {
            if (planet == null || CityCount <= 0) return 0;
            int idx = 0;
            for (int i = 0; i < CityCount; i++)
            {
                if (cities[i].Id == SelectedCityId) { idx = (i + 1) % CityCount; break; }
            }
            SelectedCityId = cities[idx].Id;
            return SelectedCityId;
        }

        public void StepDays(uint days)
        {
            if (planet == null || days == 0) return;
            planet.StepDays(days);
            RefreshBuffers();
        }

        public ulong ApplyIntervention(uint kind, int param)
        {
            if (planet == null) return 0;
            ulong seq = planet.Apply(kind, SelectedCityId, param);
            RefreshBuffers();
            for (int i = 0; i < CityCount; i++)
            {
                if (cities[i].Id == SelectedCityId)
                {
                    Vector3 n = cityNormals[i];
                    pulseCenter = n * (GlobeRadius + 0.5f);
                    pulseRot = Quaternion.FromToRotation(Vector3.up, n);
                    pulseTimer = 1.6f;
                    break;
                }
            }
            return seq;
        }

        public void TickAndDraw(
            uint scale, float dt, Bounds drawBounds,
            Mesh globeMesh, Material globeMat,
            Mesh markerMesh, Material playableMat, Material normalMat, Material crisisMat,
            Material corridorMat, Material starMat, Matrix4x4[] starMatrices,
            Mesh ringMesh = null, Material highlightMat = null, Material atmosphereMat = null,
            Material cloudMat = null, Material hazardZoneMat = null)
        {
            if (planet == null) return;
            if (scale > 0)
            {
                dayAccumulator += dt * scale * 0.5f;
                uint days = (uint)Mathf.FloorToInt(dayAccumulator);
                if (days > 0)
                {
                    dayAccumulator -= days;
                    planet.StepDays(Math.Min(days, 365u));
                    RefreshBuffers();
                }
            }
            cloudYaw = Mathf.Repeat(cloudYaw + dt * 1.4f, 360f);
            cloudMatrix[0] = Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0f, cloudYaw, 0f), Vector3.one * (GlobeRadius * 2.04f));
            flightPhase = Mathf.Repeat(flightPhase + dt * (scale > 0 ? 0.25f : 0.08f), 1f);
            hazardPulsePhase += dt * 2.4f;
            UpdateDynamicOverlayMatrices();
            if (markerMesh != null && starMat != null && starMatrices != null && starMatrices.Length > 0)
            {
                var sp = new RenderParams(starMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(sp, markerMesh, 0, starMatrices, starMatrices.Length);
            }
            if (globeMesh != null && globeMat != null)
            {
                if (globeMat.HasProperty(HazardCountId))
                {
                    globeMat.SetInt(HazardCountId, hazardUniformCount);
                    if (hazardUniformCount > 0) globeMat.SetVectorArray(HazardPointsId, hazardPoints);
                }
                if (globeMat.HasProperty(TimeSecId)) globeMat.SetFloat(TimeSecId, hazardPulsePhase);
                var p = new RenderParams(globeMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(p, globeMesh, 0, globeMatrix, 1);
            }
            if (globeMesh != null && atmosphereMat != null)
            {
                var ap = new RenderParams(atmosphereMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(ap, globeMesh, 0, atmosphereMatrix, 1);
            }
            if (globeMesh != null && cloudMat != null)
            {
                if (cloudMat.HasProperty(TimeSecId)) cloudMat.SetFloat(TimeSecId, hazardPulsePhase);
                var clp = new RenderParams(cloudMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(clp, globeMesh, 0, cloudMatrix, 1);
            }
            if (corridorCount > 0 && globeMesh != null && corridorMat != null)
            {
                var cp = new RenderParams(corridorMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(cp, globeMesh, 0, corridorMatrices, corridorCount);
            }
            if (normalFlightCount > 0 && globeMesh != null && corridorMat != null)
            {
                var nfp = new RenderParams(corridorMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(nfp, globeMesh, 0, normalFlightMatrices, normalFlightCount);
            }
            if (crisisFlightCount > 0 && globeMesh != null && crisisMat != null)
            {
                var cfp = new RenderParams(crisisMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshInstanced(cfp, globeMesh, 0, crisisFlightMatrices, crisisFlightCount);
            }
            if (hazardZoneCount > 0 && ringMesh != null)
            {
                Material hzMat = hazardZoneMat != null ? hazardZoneMat : crisisMat;
                if (hzMat != null)
                {
                    var hzp = new RenderParams(hzMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(hzp, ringMesh, 0, hazardZoneMatrices, hazardZoneCount);
                }
            }
            Mesh beaconMesh = globeMesh != null ? globeMesh : markerMesh;
            if (beaconMesh != null)
            {
                if (playableCount > 0 && playableMat != null)
                {
                    var p = new RenderParams(playableMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(p, beaconMesh, 0, playableMatrices, playableCount);
                }
                if (normalCount > 0 && normalMat != null)
                {
                    var p = new RenderParams(normalMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(p, beaconMesh, 0, normalMatrices, normalCount);
                }
                if (crisisCount > 0 && crisisMat != null)
                {
                    var p = new RenderParams(crisisMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(p, beaconMesh, 0, crisisMatrices, crisisCount);
                }
            }
            effects?.Draw(dt, LastSummary.Day, CityCount, cities, outbreak, cityNormals, GlobeRadius,
                ringMesh, globeMesh, markerMesh, drawBounds);
            if (ringMesh != null && highlightMat != null)
            {
                for (int i = 0; i < CityCount; i++)
                {
                    if (cities[i].Id == SelectedCityId)
                    {
                        Vector3 n = cityNormals[i];
                        Quaternion rot = Quaternion.FromToRotation(Vector3.up, n);
                        selectedRingMatrix[0] = Matrix4x4.TRS(n * (GlobeRadius + 0.5f), rot, Vector3.one * 3.2f);
                        var srp = new RenderParams(highlightMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                        Graphics.RenderMeshInstanced(srp, ringMesh, 0, selectedRingMatrix, 1);
                        break;
                    }
                }
                if (pulseTimer > 0f)
                {
                    pulseTimer = Mathf.Max(0f, pulseTimer - dt);
                    float pr = (1.2f - pulseTimer) * 10f + 2.5f;
                    pulseRingMatrix[0] = Matrix4x4.TRS(pulseCenter, pulseRot, Vector3.one * pr);
                    var prp = new RenderParams(highlightMat) { worldBounds = drawBounds, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                    Graphics.RenderMeshInstanced(prp, ringMesh, 0, pulseRingMatrix, 1);
                }
            }
        }

        static Vector3 LatLonNormal(double latDeg, double lonDeg)
        {
            float lat = (float)(latDeg * Math.PI / 180.0);
            float lon = (float)(lonDeg * Math.PI / 180.0);
            float cosLat = Mathf.Cos(lat);
            return new Vector3(cosLat * Mathf.Sin(lon), Mathf.Sin(lat), cosLat * Mathf.Cos(lon));
        }

        void RefreshBuffers()
        {
            LastSummary = planet.Summary();
            CityCount = planet.FillCities(cities);
            EventCount = planet.FillEvents(0, events);
            Status = planet.Status();
            planet.FillOutbreak(outbreak);
            if (effects != null)
            {
                for (int page = 0; page < MaxEffectPages; page++)
                {
                    int n = planet.FillEvents(effects.LastSeq, effectEvents);
                    effects.Ingest(effectEvents, n, LastSummary.Day);
                    if (n < effectEvents.Length) break;
                }
            }
            playableCount = normalCount = crisisCount = corridorCount = hazardUniformCount = 0;
            InfectedCityCount = 0;
            CrisisCityCount = 0;
            DisasterCityCount = 0;

            for (int i = 0; i < CityCount; i++)
            {
                var c = cities[i];
                bool disaster = outbreak[i].DisasterKind != 0;
                if (c.PandemicActive != 0) InfectedCityCount++;
                if (disaster) DisasterCityCount++;
                if (c.PandemicActive != 0 || disaster || c.OrderScore <= -20) CrisisCityCount++;
                Vector3 normal = LatLonNormal(c.LatDeg, c.LonDeg);
                cityNormals[i] = normal;
                float beaconSize = (c.PlayableTile != 0 ? 1.15f : 0.78f) + Mathf.Clamp((float)c.Population / 40_000_000f, 0.0f, 0.35f);
                Quaternion rot = Quaternion.FromToRotation(Vector3.up, normal);
                Vector3 center = normal * (GlobeRadius + 0.42f);
                cityPositions[i] = center;
                Matrix4x4 m = Matrix4x4.TRS(center, rot, Vector3.one * beaconSize);

                if ((c.PandemicActive != 0 || disaster || c.OrderScore <= -15) && hazardUniformCount < MaxCities)
                {
                    float sev = c.PandemicActive != 0 || disaster ? 1.0f : Mathf.Clamp01((-c.OrderScore - 15f) / 45f + 0.35f);
                    hazardPoints[hazardUniformCount++] = new Vector4(normal.x, normal.y, normal.z, sev);
                }

                if (c.PandemicActive != 0 || disaster || c.OrderScore <= -20)
                {
                    if (crisisCount < MaxCities) crisisMatrices[crisisCount++] = m;
                }
                else if (c.PlayableTile != 0)
                {
                    if (playableCount < MaxCities) playableMatrices[playableCount++] = m;
                }
                else
                {
                    if (normalCount < MaxCities) normalMatrices[normalCount++] = m;
                }
            }

            // Draw every real trade corridor (the roads an outbreak and refugees travel) as a dotted great-circle arc.
            for (int k = 0; k < corridorLinks && corridorCount + DotsPerCorridor <= MaxCorridorDots; k++)
            {
                int ia = (int)corridors[k].FromCity - 1, ib = (int)corridors[k].ToCity - 1;
                if (ia < 0 || ib < 0 || ia >= CityCount || ib >= CityCount) continue;
                Vector3 a = cityNormals[ia], b = cityNormals[ib];
                for (int d = 1; d <= DotsPerCorridor; d++)
                {
                    float t = d / (DotsPerCorridor + 1f);
                    Vector3 arc = Vector3.Slerp(a, b, t).normalized * (GlobeRadius + 0.6f + Mathf.Sin(t * Mathf.PI) * 2.4f);
                    corridorMatrices[corridorCount++] = Matrix4x4.TRS(arc, Quaternion.identity, Vector3.one * 0.55f);
                }
            }
            UpdateDynamicOverlayMatrices();
            if (CityCount > 0)
            {
                if (InfectedCityCount == 0)
                {
                    CureProgressPct = LastSummary.GoalsCompleted > 0 ? 100f : 0f;
                }
                else
                {
                    float healthyFrac = (CityCount - InfectedCityCount) / (float)CityCount;
                    float goalFrac = LastSummary.GoalsTotal > 0 ? LastSummary.GoalsCompleted / (float)LastSummary.GoalsTotal : 0f;
                    float orderBoost = Mathf.Clamp01((LastSummary.GlobalOrder + 50f) / 100f) * 0.25f;
                    CureProgressPct = Mathf.Clamp((healthyFrac * 0.5f + goalFrac * 0.35f + orderBoost) * 100f, 1f, 99f);
                }
            }
            else
            {
                CureProgressPct = 0f;
            }
        }

        void UpdateDynamicOverlayMatrices()
        {
            normalFlightCount = crisisFlightCount = hazardZoneCount = SpreadingCorridorCount = 0;
            if (CityCount <= 0) return;

            for (int i = 0; i < CityCount && i < MaxCities; i++)
            {
                var c = cities[i];
                bool disaster = outbreak[i].DisasterKind != 0;
                if (c.PandemicActive != 0 || disaster || c.OrderScore <= -15)
                {
                    Vector3 n = cityNormals[i];
                    Quaternion rot = Quaternion.FromToRotation(Vector3.up, n);
                    float prevalence = c.Population == 0 ? 0f : (float)((double)outbreak[i].Infected / c.Population);
                    // The ring grows with how much of the city is sick: a seeded city is small, a swamped one is wide.
                    float baseSize = 3.2f + 3.6f * Mathf.Clamp01(Mathf.Sqrt(prevalence) * 4f) + (disaster ? 1.4f : 0f);
                    float pulse = baseSize + 1.4f * (0.5f + 0.5f * Mathf.Sin(hazardPulsePhase + i * 0.9f));
                    hazardZoneMatrices[hazardZoneCount++] = Matrix4x4.TRS(n * (GlobeRadius + 0.45f), rot, Vector3.one * pulse);
                }
            }
            // One traveller per corridor. Where an outbreak is crossing it the dot runs from the sick city to the
            // healthy one in red and grows; the player can watch the plague choose its next victim.
            for (int k = 0; k < corridorLinks && k < MaxCorridors; k++)
            {
                int ia = (int)corridors[k].FromCity - 1, ib = (int)corridors[k].ToCity - 1;
                if (ia < 0 || ib < 0 || ia >= CityCount || ib >= CityCount) continue;
                bool aSick = cities[ia].PandemicActive != 0, bSick = cities[ib].PandemicActive != 0;
                bool crossing = aSick != bSick;
                int from = bSick && !aSick ? ib : ia, to = from == ia ? ib : ia;
                float t = Mathf.Repeat(flightPhase + k * 0.173f, 1f);
                Vector3 arc = Vector3.Slerp(cityNormals[from], cityNormals[to], t).normalized * (GlobeRadius + 0.7f + Mathf.Sin(t * Mathf.PI) * 2.8f);
                bool crisisArc = aSick || bSick || cities[ia].OrderScore <= -20 || cities[ib].OrderScore <= -20;
                Matrix4x4 fm = Matrix4x4.TRS(arc, Quaternion.identity, Vector3.one * (crossing ? 1.25f : crisisArc ? 0.95f : 0.78f));
                if (crisisArc) crisisFlightMatrices[crisisFlightCount++] = fm;
                else normalFlightMatrices[normalFlightCount++] = fm;
                if (crossing) SpreadingCorridorCount++;
            }
        }

        public void Dispose()
        {
            Unload();
            effects?.Dispose();
            effects = null;
        }
    }
}
