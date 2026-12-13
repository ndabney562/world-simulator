using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Profiling;
using UnityEngine.Rendering;
using WorldSim.Bridge;
using WorldSim.Providers;

namespace WorldSim.Rendering
{
    public enum WorldScenario { Sandbox, HeatwaveCrisis, PandemicContainment, GoldenAge }
    /// <summary>Real58-footprint block, retained synthetic people and core-driven calendar/light.</summary>
    public sealed class SliceDemo : MonoBehaviour
    {
        public long Seed=71449;
        public int StartYear=2026,StartMonth=6,StartDay=22,StartHourUtc=11,StartMinuteUtc=22,StartSecondUtc=30;
        SliceHost host;
        CesiumEarthBackdrop earthBackdrop;
        RegionRenderer regionRenderer;
        PlanetGlobeView planetGlobe;
        SolarSystemView solarSystem;
        CosmicScaleView cosmicView;
        readonly SliceFrame frame=new SliceFrame();
        SliceCamera orbit;
        SlicePicker picker;
        readonly SliceTapGesture tap=new SliceTapGesture();
        SliceInspection inspection;
        string inspectionText="";
        ulong consequenceRoot;
        public SliceInspection CurrentInspection=>inspection;
        /// <summary>Set by the HUD: true when a screen point (Input coordinates) is over a HUD control.</summary>
        public Func<Vector2,bool> UiHitTest;
        /// <summary>Raised after a successful tap inspection.</summary>
        public event Action<SliceInspection> Inspected;
        /// <summary>Raised once per newly applied intervention: subject and consequence root.</summary>
        public event Action<ulong,ulong> Cast;
        /// <summary>Raised after a load replaces the world; earlier roots no longer apply.</summary>
        public event Action WorldReplaced;
        public string Notice=>notice;
        public string StatusText=>status;
        public string InspectorText=>inspectionText;
        public int InspectionQueries {get;private set;}
        public RegionRenderer ActiveRegion=>InGlobalRegion?regionRenderer:null;
        public PlanetGlobeView ActivePlanet=>InPlanetGlobe?planetGlobe:null;
        public SolarSystemView ActiveSolar=>InSolarSystem?solarSystem:null;
        public CosmicScaleView ActiveCosmic=>InCosmicScale?cosmicView:null;
        CalendarPresentation calendar;
        Camera sceneCamera;
        GameObject staticRoot,groundRoot;
        Mesh staticMesh,groundMesh,capsuleMesh,barMesh,globeMesh,orbitRingMesh,saturnRingMesh;
        Material[] staticMaterials,regionBuildingMaterials,solarBodyMaterials;
        Material groundMaterial,residentMaterial,aggregateMaterial,regionBuildingMaterial,regionGroundMaterial,globeMaterial;
        Material starMaterial,orbitMaterial,saturnRingMaterial,planetPlayableMaterial,planetNormalMaterial,planetCrisisMaterial,planetCorridorMaterial,selectionHighlightMaterial;
        Material sidewalkMaterial,treeTrunkMaterial,treeCanopyMaterial,atmosphereMaterial,sunHaloMaterial,roadMaterial,roadMarkingMaterial,rooftopMaterial,vehicleBodyMaterial,vehicleCabMaterial,landmarkMaterial,weatherMaterial,lampPostMaterial,lampBulbMaterial,parkLawnMaterial,planetCloudMaterial,planetHazardMaterial,galaxyCoreMaterial,galaxyArmMaterial,cosmicWebNodeMaterial,cosmicWebFilamentMaterial,skylineMaterial,virusCapsidMaterial,hostCellMaterial;
        Shader cityBuildingShader;
        static readonly int CitySunDirId = Shader.PropertyToID("_SunDir");
        static readonly int CityNightFactorId = Shader.PropertyToID("_NightFactor");
        static readonly int CityWindowScaleId = Shader.PropertyToID("_WindowScale");
        Matrix4x4[] lampPostMatrices,lampBulbMatrices,parkStripMatrices,skylineMatrices;
        const int WeatherParticleCount=96;
        readonly Matrix4x4[] weatherMatrices=new Matrix4x4[WeatherParticleCount];
        readonly float[] weatherHeights=new float[WeatherParticleCount];
        readonly float[] weatherOffsetsX=new float[WeatherParticleCount];
        readonly float[] weatherOffsetsZ=new float[WeatherParticleCount];
        double weatherStormUntil;
        bool planetAngleEasing;
        public bool IsWeatherStormActive=>Time.realtimeSinceStartupAsDouble<weatherStormUntil||(InGlobalRegion&&regionRenderer!=null&&regionRenderer.LastSummary.StormActive!=0);
        public WorldScenario ActiveScenario {get;private set;}=WorldScenario.Sandbox;
        public bool CrisisEscalated {get;private set;}
        public string ScenarioLabel=>ActiveScenario switch {WorldScenario.HeatwaveCrisis=>"Heatwave",WorldScenario.PandemicContainment=>"Pandemic",WorldScenario.GoldenAge=>"Golden Age",_=>"Sandbox"};
        public void SelectScenario(WorldScenario scenario)
        {
            ActiveScenario=scenario;
            CrisisEscalated=false;
            switch(scenario)
            {
                case WorldScenario.HeatwaveCrisis:
                    notice="Scenario: Heatwave Crisis — stabilize grid & public order.";
                    if(InPlanetGlobe) {try{ApplyPlanetIntervention(1,45);}catch(Exception){}}
                    else if(host!=null&&!InGlobalRegion&&!InSolarSystem) {try{Storm(3600000000UL);}catch(Exception){}}
                    break;
                case WorldScenario.PandemicContainment:
                    notice="Scenario: Pandemic Containment — stop outbreaks before contagion cascades.";
                    if(InPlanetGlobe) {try{ApplyPlanetIntervention(2,45);}catch(Exception){}}
                    else if(host!=null&&!InGlobalRegion&&!InSolarSystem&&frame.RenderedResidents>0) {try{host.Illness(frame.Residents[0].Id,0);}catch(Exception){}}
                    break;
                case WorldScenario.GoldenAge:
                    notice="Scenario: Golden Age — sustain high order and complete civic goals.";
                    break;
                default:
                    notice="Scenario: Sandbox — open-ended world simulation.";
                    break;
            }
        }
        public WorldScenario CycleScenario()
        {
            var next=(WorldScenario)(((int)ActiveScenario+1)%4);
            SelectScenario(next);
            return next;
        }
        public void EvaluateCrisisChain(int orderScore,bool stormOrOutbreakActive)
        {
            if(CrisisEscalated) return;
            if(ActiveScenario!=WorldScenario.HeatwaveCrisis&&ActiveScenario!=WorldScenario.PandemicContainment) return;
            if(orderScore<=-25||(stormOrOutbreakActive&&orderScore<=-10))
            {
                CrisisEscalated=true;
                notice=ActiveScenario==WorldScenario.HeatwaveCrisis
                    ?"Crisis chain escalated: Heatwave straining grid and public order!"
                    :"Crisis chain escalated: Contagion straining clinics and public order!";
            }
        }
        readonly Matrix4x4[] sidewalkMatrix=new Matrix4x4[1];
        Matrix4x4[] treeTrunkMatrices,treeCanopyMatrices,roadMatrices,roadMarkingMatrices,rooftopMatrices,vehicleBodyMatrices,vehicleCabMatrices;
        const int VehicleCount=12;
        readonly int[] vehicleRoadIndices=new int[VehicleCount];
        readonly float[] vehicleProgress=new float[VehicleCount];
        readonly float[] vehicleSpeeds=new float[VehicleCount];
        Bounds trafficBounds;
        Texture2D facadeTexture,commercialFacadeTexture,groundTexture,earthTexture,jupiterTexture,marsTexture,moonTexture,venusTexture,saturnTexture,neptuneTexture;
        Matrix4x4[] starMatrices;
        double scaleTransitionLockUntil;
        readonly Matrix4x4[] aggregateMatrices=new Matrix4x4[SliceFrame.BuildingCount];
        readonly SliceBuilding[] featured=new SliceBuilding[SliceFrame.BuildingCount];
        Bounds drawBounds;
        bool streetRequested,pointerUiCapture,saving;
        ulong streetFollowId;
        uint regionScale=1;
        string notice="",status="",logPath="";
        StreamWriter log;
        double runStart,nextLog,nextStatus;
        int windowFrames;
        double frameSum,frameMax,fillSum,applySum,applyMax;
        ulong tickStart;
        int layoutWidth,layoutHeight;
        float fps,meanFrame,maxFrame,meanFill,meanApply,maxApply;
        public SliceFrame CurrentFrame => frame;
        public SliceGeometry Geometry => host?.Geometry;
        public CesiumEarthBackdrop EarthBackdrop => earthBackdrop;
        public bool InGlobalRegion => regionRenderer != null && regionRenderer.Active;
        /// <summary>Course Correction Step 2: photoreal Google 3D Tiles are the primary city view; the procedural city is the fallback.</summary>
        public bool TilesArePrimary => earthBackdrop != null && earthBackdrop.TilesArePrimary;
        public CityViewMode CityView => earthBackdrop != null ? earthBackdrop.CityView : CityViewMode.ProceduralFallback;
        bool InCityTier => !InGlobalRegion && !InPlanetGlobe && !InSolarSystem && !InCosmicScale;
        void OnCityViewChanged(CityViewMode mode) => ApplyCityView();
        /// <summary>Shows the procedural Bay Ridge massing and ground only when the tiles are not the primary view.</summary>
        void ApplyCityView()
        {
            bool procedural=!TilesArePrimary;
#if UNITY_WEBGL && !UNITY_EDITOR
            // Course Correction Step 3: photoreal tiles make residents tiny from the overview, so move in to the street once.
            if(!procedural&&InCityTier&&!webStreetApplied&&orbit!=null&&orbit.IsDefaultView)
            {
                WebTilesBridge.StreetView(orbit.Target,out var viewTarget,out float viewDistance,out float viewPitch);
                orbit.SetView(viewTarget,viewDistance,orbit.Yaw,viewPitch);webStreetApplied=true;
            }
            if(procedural) webStreetApplied=false;
#endif
            if(regionRenderer!=null) regionRenderer.ProceduralSceneryHidden=!procedural;
            if(!InCityTier) return;
            if(staticRoot!=null) staticRoot.SetActive(procedural);
            if(groundRoot!=null) groundRoot.SetActive(procedural);
        }
        public bool InPlanetGlobe => planetGlobe != null && planetGlobe.Active;
        public bool InSolarSystem => solarSystem != null && solarSystem.Active;
        public bool InCosmicScale => cosmicView != null && cosmicView.Active;
        public uint ActiveScale => (InGlobalRegion || InPlanetGlobe || InSolarSystem || InCosmicScale) ? regionScale : frame.Scale;
        public SliceCamera Orbit => orbit;
        public Camera SceneCamera => sceneCamera;
        public string CsvPath => logPath;
        public double LastFillMs { get; private set; }
        public SliceAdvanceStats LastAdvance { get; private set; }
        public string CalendarText => calendar?.Text??"";
        public bool WaitingForStreet => streetRequested;
        /// <summary>True while the street-level camera is locked on a resident (iPhone and Mac; tiles or fallback city).</summary>
        public bool StreetFollowing => orbit!=null&&orbit.StreetMode&&streetFollowId!=0;
        public ulong StreetFollowId => streetFollowId;
        public const float MinScaleLogM=-7.0f;
        public const float MaxScaleLogM=26.5f;
        public const double CityMetersPerUnit=1.0;
        public const double EarthMetersPerUnit=6371000.0/PlanetGlobeView.GlobeRadius;
        public const double SolarMetersPerUnit=1.495978707e11/30.0;
        public const double GalaxyMetersPerUnit=5.0e18;
        public const double UniverseMetersPerUnit=8.0e23;
        public const double MicroMetersPerUnit=3.0e-9;
        float scaleCrossfade;
        bool scaleEasing;
        float scaleEaseFrom,scaleEaseTo,scaleEaseDuration;
        double scaleEaseStart;
        double tierOpticalScale=1.0;
        public float ScaleCrossfadeAlpha=>scaleCrossfade;
        public bool IsScaleEasing=>scaleEasing;
        public string ScaleLabel => InCosmicScale ? cosmicView.DisplayName : InSolarSystem ? "Solar System" : InPlanetGlobe ? "Planet Earth" : InGlobalRegion ? regionRenderer.ActiveCityName : "Bay Ridge, NYC";
        public static double ComputeOpticalWidthMeters(float effectiveDistanceUnits,double metersPerUnit,float fovDeg,float aspect)
        {
            double tanHalfFov=Math.Tan(Mathf.Clamp(fovDeg,10f,120f)*Math.PI/360.0);
            double safeAspect=Math.Max(0.25,aspect);
            return Math.Max(1e-12,2.0*Math.Max(0.05,effectiveDistanceUnits)*tanHalfFov*safeAspect*metersPerUnit);
        }
        public static float ComputeOpticalScaleLogMeters(float effectiveDistanceUnits,double metersPerUnit,float fovDeg,float aspect)
        {
            return (float)Math.Log10(ComputeOpticalWidthMeters(effectiveDistanceUnits,metersPerUnit,fovDeg,aspect));
        }
        public static float ComputeDistanceForOpticalScale(float logMeters,double metersPerUnit,float fovDeg,float aspect)
        {
            double tanHalfFov=Math.Tan(Mathf.Clamp(fovDeg,10f,120f)*Math.PI/360.0);
            double safeAspect=Math.Max(0.25,aspect);
            double widthMeters=Math.Pow(10.0,logMeters);
            double dist=widthMeters/(2.0*tanHalfFov*safeAspect*metersPerUnit);
            return (float)Math.Max(0.05,Math.Min(1e6,dist));
        }
        public float ScaleLogMeters
        {
            get
            {
                if(orbit==null) return 2.2f;
                float fov=sceneCamera!=null?sceneCamera.fieldOfView:60f;
                float aspect=(sceneCamera!=null&&sceneCamera.aspect>0.1f)?sceneCamera.aspect:1.6f;
                float raw;
                if(InCosmicScale)
                {
                    if(cosmicView.Tier==CosmicTier.MicroPathogen) raw=ComputeOpticalScaleLogMeters(orbit.Distance,MicroMetersPerUnit*tierOpticalScale,fov,aspect);
                    else if(cosmicView.Tier==CosmicTier.ObservableUniverse) raw=ComputeOpticalScaleLogMeters(orbit.Distance,UniverseMetersPerUnit*tierOpticalScale,fov,aspect);
                    else raw=ComputeOpticalScaleLogMeters(orbit.Distance,GalaxyMetersPerUnit*tierOpticalScale,fov,aspect);
                }
                else if(InSolarSystem) raw=ComputeOpticalScaleLogMeters(orbit.Distance,SolarMetersPerUnit*tierOpticalScale,fov,aspect);
                else if(InPlanetGlobe) raw=ComputeOpticalScaleLogMeters(Mathf.Max(0.1f,orbit.Distance-PlanetGlobeView.GlobeRadius),EarthMetersPerUnit*tierOpticalScale,fov,aspect);
                else raw=ComputeOpticalScaleLogMeters(orbit.Distance,CityMetersPerUnit*tierOpticalScale,fov,aspect);
                return Mathf.Clamp(raw,MinScaleLogM,MaxScaleLogM);
            }
        }
        public void EaseToScaleLogMeters(float targetLogMeters,float durationSeconds=0.85f)
        {
            scaleEaseFrom=ScaleLogMeters;
            scaleEaseTo=Mathf.Clamp(targetLogMeters,MinScaleLogM,MaxScaleLogM);
            scaleEaseDuration=Mathf.Max(0.05f,durationSeconds);
            scaleEaseStart=Time.realtimeSinceStartupAsDouble;
            scaleEasing=true;
        }
        public void CancelScaleEase() { scaleEasing=false; }
        static double ComputeRawOpticalDistance(float logMeters,double metersPerUnit,float fovDeg,float aspect)
        {
            double tanHalfFov=Math.Tan(Mathf.Clamp(fovDeg,10f,120f)*Math.PI/360.0);
            double safeAspect=Math.Max(0.25,aspect);
            return Math.Pow(10.0,logMeters)/(2.0*tanHalfFov*safeAspect*metersPerUnit);
        }
        public void SetScaleLogMeters(float logMeters)
        {
            if(orbit==null) return;
            float clamped=Mathf.Clamp(logMeters,MinScaleLogM,MaxScaleLogM);
            float fov=sceneCamera!=null?sceneCamera.fieldOfView:60f;
            float aspect=(sceneCamera!=null&&sceneCamera.aspect>0.1f)?sceneCamera.aspect:1.6f;
            scaleTransitionLockUntil=Time.realtimeSinceStartupAsDouble+0.25;
            if(clamped<0.6f)
            {
                if(!InCosmicScale||cosmicView.Tier!=CosmicTier.MicroPathogen) SwitchToCosmic(CosmicTier.MicroPathogen);
                double rawDist=ComputeRawOpticalDistance(clamped,MicroMetersPerUnit,fov,aspect);
                float dist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.05,rawDist)),10f,200f);
                tierOpticalScale=rawDist/dist;
                orbit.SetView(Vector3.zero,dist,orbit.Yaw,orbit.Pitch);
            }
            else if(clamped<4.8f)
            {
                if(InPlanetGlobe||InSolarSystem||InCosmicScale)
                {
                    if(InPlanetGlobe&&planetGlobe!=null&&planetGlobe.SelectedCity.PlayableTile!=0) EnterFocusedCity();
                    else ReturnToBayRidge();
                }
                double rawDist=ComputeRawOpticalDistance(clamped,CityMetersPerUnit,fov,aspect);
                float dist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.05,rawDist)),8f,480f);
                tierOpticalScale=rawDist/dist;
                orbit.SetView(orbit.Target,dist,orbit.Yaw,Mathf.Clamp(orbit.Pitch,18f,65f));
            }
            else if(clamped<9.5f)
            {
                if(!InPlanetGlobe) SwitchToPlanetGlobe();
                double rawDist=ComputeRawOpticalDistance(clamped,EarthMetersPerUnit,fov,aspect);
                float effectiveCamDist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.1,rawDist)),22f,180f);
                tierOpticalScale=rawDist/effectiveCamDist;
                orbit.SetView(Vector3.zero,PlanetGlobeView.GlobeRadius+effectiveCamDist,orbit.Yaw,orbit.Pitch);
            }
            else if(clamped<16.0f)
            {
                if(!InSolarSystem) SwitchToSolarSystem();
                double rawDist=ComputeRawOpticalDistance(clamped,SolarMetersPerUnit,fov,aspect);
                float dist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.05,rawDist)),48f,230f);
                tierOpticalScale=rawDist/dist;
                orbit.SetView(Vector3.zero,dist,orbit.Yaw,orbit.Pitch);
            }
            else if(clamped<22.5f)
            {
                if(!InCosmicScale||cosmicView.Tier!=CosmicTier.MilkyWay) SwitchToCosmic(CosmicTier.MilkyWay);
                double rawDist=ComputeRawOpticalDistance(clamped,GalaxyMetersPerUnit,fov,aspect);
                float dist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.05,rawDist)),48f,215f);
                tierOpticalScale=rawDist/dist;
                orbit.SetView(Vector3.zero,dist,orbit.Yaw,orbit.Pitch);
            }
            else
            {
                if(!InCosmicScale||cosmicView.Tier!=CosmicTier.ObservableUniverse) SwitchToCosmic(CosmicTier.ObservableUniverse);
                double rawDist=ComputeRawOpticalDistance(clamped,UniverseMetersPerUnit,fov,aspect);
                float dist=Mathf.Clamp((float)Math.Min(1e6,Math.Max(0.05,rawDist)),48f,215f);
                tierOpticalScale=rawDist/dist;
                orbit.SetView(Vector3.zero,dist,orbit.Yaw,orbit.Pitch);
            }
        }
        static readonly string[] ScaleBenchmarks =
        {
            "Ref: ~100 nm SARS-CoV-2 capsid · 10x smaller than a bacterium",
            "Ref: ~10 um human red blood cell · 100x larger than a virus",
            "Ref: ~1.7 m human scale · street-level pedestrian view",
            "Ref: ~15 m 4-story Brooklyn brownstone · ~180 m city block",
            "Ref: ~1.5 km urban district · ~320 m Empire State silhouette",
            "Ref: ~12,742 km Earth diameter · ~384,400 km to the Moon",
            "Ref: ~150M km (1 AU) Earth-Sun · ~30 AU to Neptune",
            "Ref: ~105,700 light-years Milky Way · Sun at ~26,000 ly",
            "Ref: ~93 billion light-years Observable Universe · ~2T galaxies",
        };
        public static int GetScaleBenchmarkBand(float logMeters)
        {
            if(logMeters<-5.5f) return 0;
            if(logMeters<0.0f) return 1;
            if(logMeters<1.4f) return 2;
            if(logMeters<3.0f) return 3;
            if(logMeters<4.8f) return 4;
            if(logMeters<9.5f) return 5;
            if(logMeters<16.0f) return 6;
            if(logMeters<22.5f) return 7;
            return 8;
        }
        public static string FormatScaleBenchmark(int band)
        {
            return ScaleBenchmarks[Mathf.Clamp(band,0,ScaleBenchmarks.Length-1)];
        }
        public static string FormatScaleReadout(float logMeters,string placeLabel)
        {
            return "10^"+logMeters.ToString("F1",CultureInfo.InvariantCulture)+" m · "+placeLabel;
        }
        public static string FormatPhysicalSpan(float logMeters)
        {
            var c=CultureInfo.InvariantCulture;
            if(logMeters<-6f) return (Math.Pow(10.0,logMeters+9.0)).ToString("F0",c)+" nm";
            if(logMeters<-3f) return (Math.Pow(10.0,logMeters+6.0)).ToString("F1",c)+" µm";
            if(logMeters<0f) return (Math.Pow(10.0,logMeters+3.0)).ToString("F0",c)+" mm";
            if(logMeters<3f) return (Math.Pow(10.0,logMeters)).ToString("F0",c)+" m";
            if(logMeters<6f) return (Math.Pow(10.0,logMeters-3.0)).ToString("F1",c)+" km";
            if(logMeters<10.5f)
            {
                double km=Math.Pow(10.0,logMeters-3.0);
                return km>=1e6?(km/1e6).ToString("F1",c)+"M km":km.ToString("N0",c)+" km";
            }
            if(logMeters<15.5f) return (Math.Pow(10.0,logMeters)/1.495978707e11).ToString("F1",c)+" AU";
            if(logMeters<24.5f)
            {
                double ly=Math.Pow(10.0,logMeters)/9.4607e15;
                if(ly>=1e6) return (ly/1e6).ToString("F1",c)+"M ly";
                if(ly>=1e3) return (ly/1e3).ToString("F0",c)+"k ly";
                return ly.ToString("F1",c)+" ly";
            }
            return (Math.Pow(10.0,logMeters)/9.4607e24).ToString("F0",c)+"B ly";
        }
        public static string FormatScaleReadoutWithSpan(float logMeters,string placeLabel)
        {
            return "10^"+logMeters.ToString("F1",CultureInfo.InvariantCulture)+" m ("+FormatPhysicalSpan(logMeters)+") · "+placeLabel;
        }
        public void ZoomStep(float factor) { CancelScaleEase(); orbit?.Zoom(factor); }
        public void StepScaleOut()
        {
            if (orbit == null) return;
            CancelScaleEase();
            if (InCosmicScale)
            {
                if (cosmicView.Tier == CosmicTier.MicroPathogen) ReturnToBayRidge();
                else if (cosmicView.Tier == CosmicTier.MilkyWay) SwitchToCosmic(CosmicTier.ObservableUniverse);
                else orbit.SetView(Vector3.zero, 180f, orbit.Yaw, 38f);
                return;
            }
            if (InSolarSystem) { SwitchToCosmic(CosmicTier.MilkyWay); return; }
            if (InPlanetGlobe) { SwitchToSolarSystem(); return; }
            SwitchToPlanetGlobe();
        }
        public void StepScaleIn()
        {
            if (orbit == null) return;
            CancelScaleEase();
            if (InCosmicScale)
            {
                if (cosmicView.Tier == CosmicTier.MicroPathogen) orbit.Zoom(0.75f);
                else if (cosmicView.Tier == CosmicTier.ObservableUniverse) SwitchToCosmic(CosmicTier.MilkyWay);
                else SwitchToSolarSystem();
                return;
            }
            if (InSolarSystem) { SwitchToPlanetGlobe(); return; }
            if (InPlanetGlobe)
            {
                if (planetGlobe.SelectedCity.PlayableTile != 0) EnterFocusedCity();
                else ReturnToBayRidge();
                return;
            }
            orbit.Zoom(0.65f);
        }
        static readonly Bounds SpaceDrawBounds = new Bounds(Vector3.zero, Vector3.one * 2400f);
        static readonly Color[] FeaturedColours={new Color(0.56f,0.34f,0.24f),new Color(0.68f,0.25f,0.20f),new Color(0.78f,0.72f,0.58f),new Color(0.30f,0.44f,0.56f)};

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void WorldSimFlushSave(string path,string receiver);
        [DllImport("__Internal")] static extern void WorldSimDownloadSave(string path);
        [DllImport("__Internal")] static extern void WorldSimImportSave(string path,string receiver);
        bool exportAfterFlush,browserFlushPending;
#endif
        void OnEnable()
        {
            try {Initialize();} catch {Release();throw;}
        }
        Material Material(string name,Color colour,bool instanced=false)
        {
            Shader shader=Shader.Find("Universal Render Pipeline/Lit");
            if(shader==null) throw new InvalidOperationException("Missing URP Lit shader.");
            return new Material(shader) {name=name,color=colour,enableInstancing=instanced};
        }
        void Initialize()
        {
            if(host!=null) return;
            sceneCamera=Camera.main;if(sceneCamera==null) throw new InvalidOperationException("Real block needs the scene camera.");
            Light sun=RenderSettings.sun;if(sun==null||sun.type!=LightType.Directional) throw new InvalidOperationException("Real block needs its directional sun light.");
            sun.shadows=LightShadows.Soft;sun.shadowStrength=0.6f;sun.shadowBias=0.05f;sun.shadowNormalBias=0.4f;
            calendar=new CalendarPresentation(sun);
            RenderSettings.ambientMode=AmbientMode.Trilight;
            long start=NativeWorld.UtcToSim(StartYear,(uint)StartMonth,(uint)StartDay,(uint)StartHourUtc,(uint)StartMinuteUtc,(uint)StartSecondUtc);
            host=new SliceHost(unchecked((ulong)Seed),start);LastFillMs=host.Fill(frame,out var stats);LastAdvance=stats;
            cityBuildingShader=Resources.Load<Shader>("WorldSimShaders/CityBuilding")??Shader.Find("WorldSim/CityBuilding");
            BuildGeometry(host.Geometry);
            earthBackdrop=GetComponent<CesiumEarthBackdrop>();
            if(earthBackdrop==null) earthBackdrop=gameObject.AddComponent<CesiumEarthBackdrop>();
            earthBackdrop.CityViewChanged-=OnCityViewChanged;earthBackdrop.CityViewChanged+=OnCityViewChanged;
            earthBackdrop.Configure(host.Geometry.Latitude,host.Geometry.Longitude,host.Geometry.EllipsoidalHeight);
            UpdateLayout();orbit=new SliceCamera(sceneCamera,host.Geometry.Bounds);
            capsuleMesh=ToyMeshes.Person();barMesh=ToyMeshes.Box();
            globeMesh=ProceduralSpaceVisuals.CreateUvSphereMesh();
            orbitRingMesh=ProceduralSpaceVisuals.CreateRingMesh(0.992f,1.008f,72);
            saturnRingMesh=ProceduralSpaceVisuals.CreateRingMesh(1.35f,2.25f,48);
            starMatrices=ProceduralSpaceVisuals.CreateStarfieldMatrices();
            residentMaterial=Material("Real slice residents",new Color(0.90f,0.40f,0.16f),true);
            picker=new SlicePicker(host.Geometry,capsuleMesh);
            aggregateMaterial=Material("Coarse occupancy bars",new Color(0.15f,0.45f,1),true);
            regionBuildingMaterial=Material("Region buildings",new Color(0.50f,0.49f,0.47f),true);
            landmarkMaterial=MakeCityBuildingMaterial(cityBuildingShader,"Region landmark",new Color(0.84f,0.72f,0.44f),null,1.2f);
            weatherMaterial=ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Weather particles",new Color(0.76f,0.86f,0.98f,0.58f),true);
            for(int i=0;i<WeatherParticleCount;i++)
            {
                weatherOffsetsX[i]=((i*37)%100-50)*1.3f;
                weatherOffsetsZ[i]=((i*53)%100-50)*1.3f;
                weatherHeights[i]=(i*7)%36;
            }
            regionGroundMaterial=Material("Region ground",new Color(0.22f,0.24f,0.28f),true);
            if(groundTexture!=null) { regionGroundMaterial.mainTexture=groundTexture; regionGroundMaterial.mainTextureScale=new Vector2(160f,160f); }
            regionBuildingMaterials=new[] {
                MakeCityBuildingMaterial(cityBuildingShader,"Region residential",new Color(0.66f,0.46f,0.36f),facadeTexture,1.0f),
                MakeCityBuildingMaterial(cityBuildingShader,"Region commercial",new Color(0.36f,0.48f,0.60f),commercialFacadeTexture!=null?commercialFacadeTexture:facadeTexture,1.0f),
                MakeCityBuildingMaterial(cityBuildingShader,"Region mixed",new Color(0.76f,0.70f,0.58f),commercialFacadeTexture!=null?commercialFacadeTexture:facadeTexture,1.0f),
                MakeCityBuildingMaterial(cityBuildingShader,"Region civic",new Color(0.54f,0.56f,0.58f),facadeTexture,1.0f),
            };
            foreach(var m in regionBuildingMaterials) m.EnableKeyword("_EMISSION");
            if(facadeTexture!=null)
            {
                foreach(var m in regionBuildingMaterials) m.mainTextureScale=new Vector2(2f,2f);
            }
            earthTexture=ProceduralSpaceVisuals.LoadOrCreateEarthTexture();
            jupiterTexture=ProceduralSpaceVisuals.LoadOrCreateJupiterTexture();
            marsTexture=ProceduralSpaceVisuals.LoadOrCreateMarsTexture();
            moonTexture=ProceduralSpaceVisuals.LoadOrCreateMoonTexture();
            venusTexture=ProceduralSpaceVisuals.LoadOrCreateVenusTexture();
            saturnTexture=ProceduralSpaceVisuals.LoadOrCreateSaturnTexture();
            neptuneTexture=ProceduralSpaceVisuals.LoadOrCreateNeptuneTexture();
            sidewalkMaterial=Material("Bay Ridge sidewalk",new Color(0.56f,0.56f,0.54f),true);
            roadMaterial=Material("Bay Ridge roads",new Color(0.16f,0.17f,0.19f),true);
            roadMarkingMaterial=Material("Road markings",new Color(0.84f,0.72f,0.24f),true);
            rooftopMaterial=Material("Rooftop units",new Color(0.42f,0.44f,0.47f),true);
            vehicleBodyMaterial=Material("Street vehicles",new Color(0.82f,0.34f,0.22f),true);
            vehicleCabMaterial=Material("Vehicle glass",new Color(0.75f,0.85f,0.92f),true);
            treeTrunkMaterial=Material("Street tree trunks",new Color(0.36f,0.25f,0.16f),true);
            treeCanopyMaterial=Material("Street tree canopy",new Color(0.24f,0.46f,0.22f),true);
            lampPostMaterial=Material("Street lamp posts",new Color(0.18f,0.20f,0.23f),true);
            lampBulbMaterial=Material("Street lamp bulbs",new Color(0.98f,0.88f,0.62f),true);
            lampBulbMaterial.EnableKeyword("_EMISSION");
            parkLawnMaterial=Material("Park lawn strips",new Color(0.22f,0.40f,0.20f),true);
            Vector3 sunNorm=new Vector3(0.65f,0.35f,-0.68f).normalized;
            Vector4 sunVec=new Vector4(sunNorm.x,sunNorm.y,sunNorm.z,0f);
            Shader earthSurfShader=Resources.Load<Shader>("WorldSimShaders/EarthSurface")??Shader.Find("WorldSim/EarthSurface");
            if(earthSurfShader!=null&&earthSurfShader.isSupported)
            {
                globeMaterial=new Material(earthSurfShader) {name="Planet globe",enableInstancing=true};
                globeMaterial.mainTexture=earthTexture;
                globeMaterial.SetVector("_SunDir",sunVec);
            }
            else
            {
                globeMaterial=Material("Planet globe",Color.white,true);
                globeMaterial.mainTexture=earthTexture;globeMaterial.SetFloat("_Smoothness",0.25f);
            }
            Shader earthAtmosShader=Resources.Load<Shader>("WorldSimShaders/EarthAtmosphere")??Shader.Find("WorldSim/EarthAtmosphere");
            if(earthAtmosShader!=null&&earthAtmosShader.isSupported)
            {
                atmosphereMaterial=new Material(earthAtmosShader) {name="Earth atmosphere",enableInstancing=true};
                atmosphereMaterial.SetVector("_SunDir",sunVec);
            }
            else
            {
                atmosphereMaterial=ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Earth atmosphere",new Color(0.32f,0.64f,1.0f,0.16f),true);
            }
            Shader earthCloudShader=Resources.Load<Shader>("WorldSimShaders/EarthClouds")??Shader.Find("WorldSim/EarthClouds");
            if(earthCloudShader!=null&&earthCloudShader.isSupported)
            {
                planetCloudMaterial=new Material(earthCloudShader) {name="Planet clouds",enableInstancing=true};
                planetCloudMaterial.SetVector("_SunDir",sunVec);
            }
            else
            {
                planetCloudMaterial=ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Planet clouds",new Color(0.92f,0.96f,1.0f,0.14f),true);
            }
            planetHazardMaterial=ProceduralSpaceVisuals.CreateTransparentUnlitMaterial("Planet hazard zone",new Color(0.96f,0.20f,0.18f,0.55f),true);
            Shader glowShader=Resources.Load<Shader>("WorldSimShaders/VolumetricGlow")??Shader.Find("WorldSim/VolumetricGlow");
            Shader microShader=Resources.Load<Shader>("WorldSimShaders/MicroOrganic")??Shader.Find("WorldSim/MicroOrganic");
            galaxyCoreMaterial=MakeGlowMaterial(glowShader,"Galaxy core",new Color(1.00f,0.94f,0.72f),new Color(0.95f,0.62f,0.28f),2.6f,1.15f);
            galaxyArmMaterial=MakeGlowMaterial(glowShader,"Galaxy arms",new Color(0.72f,0.88f,1.00f),new Color(0.35f,0.48f,0.98f),2.0f,0.95f);
            cosmicWebNodeMaterial=MakeGlowMaterial(glowShader,"Cosmic web nodes",new Color(1.00f,0.86f,0.98f),new Color(0.62f,0.36f,0.98f),2.1f,1.10f);
            cosmicWebFilamentMaterial=MakeGlowMaterial(glowShader,"Cosmic web filaments",new Color(0.54f,0.64f,0.98f),new Color(0.32f,0.38f,0.88f),1.4f,0.55f);
            skylineMaterial=Material("City skyline horizon",new Color(0.24f,0.26f,0.32f),true);
            virusCapsidMaterial=MakeMicroMaterial(microShader,"Virus capsid",new Color(0.04f,0.22f,0.12f),new Color(0.30f,1.00f,0.58f),1.8f);
            hostCellMaterial=MakeMicroMaterial(microShader,"Host blood cell",new Color(0.28f,0.03f,0.05f),new Color(1.00f,0.32f,0.36f),1.9f);
            sunHaloMaterial=MakeGlowMaterial(glowShader,"Sun corona",new Color(1.00f,0.88f,0.45f),new Color(1.00f,0.42f,0.12f),2.2f,1.35f);
            starMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Space stars",new Color(0.92f,0.95f,1f),true);
            orbitMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Orbit rings",new Color(0.35f,0.52f,0.78f),true);
            saturnRingMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Saturn ring",new Color(0.82f,0.75f,0.60f),true);
            planetPlayableMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Playable city",new Color(0.20f,0.92f,0.96f),true);
            planetNormalMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("World city",new Color(0.96f,0.74f,0.28f),true);
            planetCrisisMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Crisis city",new Color(0.95f,0.24f,0.24f),true);
            planetCorridorMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Corridor arc",new Color(0.45f,0.82f,0.98f),true);
            selectionHighlightMaterial=ProceduralSpaceVisuals.CreateUnlitMaterial("Selection ring",new Color(0.98f,0.82f,0.28f),true);
            var earthMiniMat=Material("Solar Earth",Color.white,true);
            earthMiniMat.mainTexture=earthTexture;earthMiniMat.SetFloat("_Smoothness",0.2f);
            var jupMat=Material("Solar Jupiter",Color.white,true);
            jupMat.mainTexture=jupiterTexture;jupMat.SetFloat("_Smoothness",0.15f);
            var venusMat=Material("Venus",Color.white,true);venusMat.mainTexture=venusTexture;
            var moonMat=Material("Moon",Color.white,true);moonMat.mainTexture=moonTexture;
            var marsMat=Material("Mars",Color.white,true);marsMat.mainTexture=marsTexture;
            var neptuneMat=Material("Neptune",Color.white,true);neptuneMat.mainTexture=neptuneTexture;
            solarBodyMaterials=new[] {
                ProceduralSpaceVisuals.CreateUnlitMaterial("Sun",new Color(1.00f,0.86f,0.32f),true),
                Material("Mercury",new Color(0.62f,0.60f,0.58f),true),
                venusMat,
                earthMiniMat,
                moonMat,
                marsMat,
                jupMat,
                MaterialWithTexture("Saturn",Color.white,saturnTexture,true),
                Material("Uranus",new Color(0.55f,0.86f,0.90f),true),
                neptuneMat,
            };
            drawBounds=host.Geometry.Bounds;drawBounds.Expand(30);Application.targetFrameRate=60;
            runStart=Time.realtimeSinceStartupAsDouble;nextLog=runStart+1;nextStatus=runStart+0.5;tickStart=frame.Tick;
            logPath=Path.Combine(Application.persistentDataPath,"vs008-real-"+Seed+"-"+DateTime.UtcNow.ToString("yyyyMMdd-HHmmss",CultureInfo.InvariantCulture)+".csv");
            log=new StreamWriter(logPath);log.WriteLine("elapsed_s,backend,seed,population,buildings,vertices,indices,tick,scale,fps,frame_mean_ms,frame_max_ms,fill_mean_ms,native_apply_per_tick_ms,native_apply_max_ms,l1,l2,local_stationary,in_transit,off_map,managed_mb,unity_mb,process_mb,thermal");log.Flush();
            calendar.Apply(frame.Sky);SyncCityBuildingLighting();RefreshStatus();
        }
        Material MakeCityBuildingMaterial(Shader shader,string name,Color tint,Texture2D tex,float windowScale)
        {
            if(shader!=null&&shader.isSupported)
            {
                var m=new Material(shader) {name=name,enableInstancing=true};
                m.color=tint;
                if(tex!=null) m.mainTexture=tex;
                m.SetFloat(CityWindowScaleId,windowScale);
                return m;
            }
            var fallback=Material(name,tint,true);
            if(tex!=null) fallback.mainTexture=tex;
            return fallback;
        }
        void SyncCityBuildingLighting()
        {
            Vector3 sunDir=frame.Sky.TowardSun.sqrMagnitude>0.0001f?frame.Sky.TowardSun.normalized:new Vector3(0.5f,0.7f,-0.5f).normalized;
            Vector4 sunVec=new Vector4(sunDir.x,sunDir.y,sunDir.z,0f);
            float nightFactor=calendar!=null?calendar.NightFactor:0f;
            if(staticMaterials!=null)
            {
                for(int i=0;i<staticMaterials.Length;i++)
                {
                    var m=staticMaterials[i];
                    if(m!=null&&m.HasProperty(CitySunDirId)) { m.SetVector(CitySunDirId,sunVec); m.SetFloat(CityNightFactorId,nightFactor); }
                }
            }
            if(regionBuildingMaterials!=null)
            {
                for(int i=0;i<regionBuildingMaterials.Length;i++)
                {
                    var m=regionBuildingMaterials[i];
                    if(m!=null&&m.HasProperty(CitySunDirId)) { m.SetVector(CitySunDirId,sunVec); m.SetFloat(CityNightFactorId,nightFactor); }
                }
            }
            if(landmarkMaterial!=null&&landmarkMaterial.HasProperty(CitySunDirId))
            {
                landmarkMaterial.SetVector(CitySunDirId,sunVec);
                landmarkMaterial.SetFloat(CityNightFactorId,nightFactor);
            }
        }
        static Material MakeGlowMaterial(Shader glowShader,string name,Color core,Color rim,float power,float intensity)
        {
            if(glowShader!=null&&glowShader.isSupported)
            {
                var m=new Material(glowShader) {name=name,enableInstancing=true};
                m.SetColor("_Color",core);m.SetColor("_RimColor",rim);
                m.SetFloat("_Power",power);m.SetFloat("_Intensity",intensity);
                return m;
            }
            return ProceduralSpaceVisuals.CreateTransparentUnlitMaterial(name,new Color(core.r,core.g,core.b,0.55f),true);
        }
        static Material MakeMicroMaterial(Shader microShader,string name,Color core,Color rim,float rimPower)
        {
            if(microShader!=null&&microShader.isSupported)
            {
                var m=new Material(microShader) {name=name,enableInstancing=true};
                m.SetColor("_CoreColor",core);m.SetColor("_RimColor",rim);m.SetFloat("_RimPower",rimPower);
                return m;
            }
            return ProceduralSpaceVisuals.CreateUnlitMaterial(name,rim,true);
        }
        Material MaterialWithTexture(string name,Color color,Texture2D tex,bool lit=false)
        {
            var m=Material(name,color,lit);
            if(tex!=null) m.mainTexture=tex;
            return m;
        }
        static Texture2D CreateFacadeTexture()
        {
            const int size=128;
            var tex=new Texture2D(size,size,TextureFormat.RGBA32,true) {name="BayRidgeFacade",wrapMode=TextureWrapMode.Repeat,filterMode=FilterMode.Bilinear};
            var pixels=new Color32[size*size];
            for(int y=0;y<size;y++)
            {
                bool cornice=y<10||y>=size-8;
                bool windowBand=y>=28&&y<98;
                for(int x=0;x<size;x++)
                {
                    int bayX=x%64;
                    bool window=windowBand&&bayX>=14&&bayX<50;
                    int hash=((x*73856093)^(y*19349663))&0xff;
                    float grain=(hash/255f-0.5f)*0.06f;
                    float v=cornice?0.84f:window?0.42f:0.94f+grain;
                    if(window&&(bayX<17||bayX>=47||y<32||y>=94)) v=0.72f;
                    byte c=(byte)Mathf.Clamp(Mathf.RoundToInt(v*255f),0,255);
                    pixels[y*size+x]=new Color32(c,c,c,255);
                }
            }
            tex.SetPixels32(pixels);tex.Apply(true,false);return tex;
        }
        static Texture2D CreateGroundTexture()
        {
            const int size=128;
            var tex=new Texture2D(size,size,TextureFormat.RGBA32,true) {name="BayRidgeGround",wrapMode=TextureWrapMode.Repeat,filterMode=FilterMode.Bilinear};
            var pixels=new Color32[size*size];
            for(int y=0;y<size;y++)
            {
                bool gridY=y<3;
                for(int x=0;x<size;x++)
                {
                    bool gridX=x<3;
                    int hash=((x*83492791)^(y*297121507))&0xff;
                    float grain=(hash/255f-0.5f)*0.07f;
                    float baseTone=(gridX||gridY)?0.38f:0.30f+grain;
                    byte r=(byte)Mathf.Clamp(Mathf.RoundToInt(baseTone*255f),0,255);
                    byte g=(byte)Mathf.Clamp(Mathf.RoundToInt((baseTone+0.01f)*255f),0,255);
                    byte b=(byte)Mathf.Clamp(Mathf.RoundToInt((baseTone+0.025f)*255f),0,255);
                    pixels[y*size+x]=new Color32(r,g,b,255);
                }
            }
            tex.SetPixels32(pixels);tex.Apply(true,false);return tex;
        }
        void BuildGeometry(SliceGeometry geometry)
        {
            facadeTexture=ProceduralSpaceVisuals.LoadOrCreateFacadeTexture(false,CreateFacadeTexture);
            commercialFacadeTexture=ProceduralSpaceVisuals.LoadOrCreateFacadeTexture(true,CreateFacadeTexture);
            groundTexture=CreateGroundTexture();
            staticMaterials=new Material[5];staticMaterials[0]=MakeCityBuildingMaterial(cityBuildingShader,"Open-data context",new Color(0.50f,0.49f,0.47f),facadeTexture,1.0f);
            for(int i=0;i<4;i++) {staticMaterials[i+1]=MakeCityBuildingMaterial(cityBuildingShader,"Featured building "+i,FeaturedColours[i],facadeTexture,1.05f);staticMaterials[i+1].EnableKeyword("_EMISSION");staticMaterials[i+1].SetColor("_EmissionColor",Color.black);}
            var groups=new List<int>[5];for(int i=0;i<5;i++) groups[i]=new List<int>();
            foreach(var row in geometry.Buildings)
            {
                int group=0;
                if(row.Featured) for(int i=0;i<SliceFrame.BuildingCount;i++) if(geometry.FeaturedIds[i]==row.Id) {group=(i%FeaturedColours.Length)+1;featured[i]=row;break;}
                for(int i=row.FirstIndex;i<row.FirstIndex+row.IndexCount;i++) groups[group].Add(geometry.Indices[i]);
            }
            var uvs=new Vector2[geometry.Vertices.Length];
            for(int i=0;i<geometry.Vertices.Length;i++)
            {
                Vector3 v=geometry.Vertices[i],n=geometry.Normals[i];
                uvs[i]=Mathf.Abs(n.y)>0.5f?new Vector2(0.02f,0.02f):new Vector2((v.x+v.z)*0.25f,v.y*0.28f);
            }
            staticMesh=new Mesh {name="Native58 footprint extrusions",vertices=geometry.Vertices,normals=geometry.Normals,uv=uvs,subMeshCount=5};
            for(int i=0;i<5;i++) staticMesh.SetTriangles(groups[i],i,false);staticMesh.bounds=geometry.Bounds;
            staticRoot=new GameObject("Native real block massing");staticRoot.AddComponent<MeshFilter>().sharedMesh=staticMesh;
            var renderer=staticRoot.AddComponent<MeshRenderer>();renderer.sharedMaterials=staticMaterials;renderer.shadowCastingMode=ShadowCastingMode.On;renderer.receiveShadows=true;
            Vector3 center=geometry.Bounds.center;Vector3 min=new Vector3(center.x-1400f,0,center.z-1400f),max=new Vector3(center.x+1400f,0,center.z+1400f);float up=geometry.Bounds.min.y-0.1f;
            float tileU=2800f*0.08f,tileV=2800f*0.08f;
            groundMesh=new Mesh {name="Presentation ground plane",vertices=new[]{new Vector3(min.x,up,min.z),new Vector3(min.x,up,max.z),new Vector3(max.x,up,max.z),new Vector3(max.x,up,min.z)},normals=new[]{Vector3.up,Vector3.up,Vector3.up,Vector3.up},uv=new[]{new Vector2(0,0),new Vector2(0,tileV),new Vector2(tileU,tileV),new Vector2(tileU,0)},triangles=new[]{0,1,2,0,2,3}};
            groundMaterial=Material("Flat presentation ground",Color.white);groundMaterial.mainTexture=groundTexture;groundRoot=new GameObject("Presentation ground plane");
            groundRoot.AddComponent<MeshFilter>().sharedMesh=groundMesh;var groundRenderer=groundRoot.AddComponent<MeshRenderer>();groundRenderer.sharedMaterial=groundMaterial;groundRenderer.shadowCastingMode=ShadowCastingMode.Off;groundRenderer.receiveShadows=true;
            sidewalkMatrix[0]=Matrix4x4.TRS(new Vector3(center.x,geometry.Bounds.min.y-0.02f,center.z),Quaternion.identity,new Vector3(geometry.Bounds.size.x+12f,0.18f,geometry.Bounds.size.z+12f));
            BuildPerimeterRoads(geometry.Bounds);
            BuildPerimeterTrees(geometry.Bounds);
            BuildPerimeterLampsAndParks(geometry.Bounds);
            BuildHorizonSkyline(geometry.Bounds);
            BuildRooftops(geometry);
            BuildTraffic(geometry.Bounds);
        }
        void BuildRooftops(SliceGeometry geometry)
        {
            var list=new List<Matrix4x4>();
            foreach(var row in geometry.Buildings)
            {
                if(row.Featured||row.Height<6f) continue;
                list.Add(Matrix4x4.TRS(new Vector3(row.Centroid.x,row.Height+0.55f,row.Centroid.y),Quaternion.identity,new Vector3(1.8f,1.1f,1.4f)));
                if(list.Count>=28) break;
            }
            rooftopMatrices=list.ToArray();
        }
        void BuildTraffic(Bounds b)
        {
            trafficBounds=b;
            vehicleBodyMatrices=new Matrix4x4[VehicleCount];
            vehicleCabMatrices=new Matrix4x4[VehicleCount];
            var rng=new System.Random(8821);
            for(int i=0;i<VehicleCount;i++)
            {
                vehicleRoadIndices[i]=i%4;
                vehicleProgress[i]=(float)rng.NextDouble();
                vehicleSpeeds[i]=0.035f+(float)rng.NextDouble()*0.025f;
            }
            StepTraffic(0f);
        }
        void StepTraffic(float dt)
        {
            if(vehicleBodyMatrices==null||vehicleCabMatrices==null) return;
            Bounds b=trafficBounds;
            float yBody=b.min.y+0.42f,yCab=b.min.y+0.92f;
            float zN=b.max.z+11f,zS=b.min.z-11f,xW=b.min.x-11f,xE=b.max.x+11f;
            float xMin=b.min.x-12f,xMax=b.max.x+12f,zMin=b.min.z-12f,zMax=b.max.z+12f;
            for(int i=0;i<VehicleCount;i++)
            {
                vehicleProgress[i]=Mathf.Repeat(vehicleProgress[i]+vehicleSpeeds[i]*dt,1f);
                int r=vehicleRoadIndices[i];
                float t=vehicleProgress[i];
                Vector3 pos;
                Vector3 bodyScale,cabScale;
                if(r==0) { pos=new Vector3(Mathf.Lerp(xMin,xMax,t),yBody,zN-2.2f); bodyScale=new Vector3(3.2f,0.75f,1.6f); cabScale=new Vector3(1.6f,0.55f,1.4f); }
                else if(r==1) { pos=new Vector3(Mathf.Lerp(xMax,xMin,t),yBody,zS+2.2f); bodyScale=new Vector3(3.2f,0.75f,1.6f); cabScale=new Vector3(1.6f,0.55f,1.4f); }
                else if(r==2) { pos=new Vector3(xW+2.2f,yBody,Mathf.Lerp(zMin,zMax,t)); bodyScale=new Vector3(1.6f,0.75f,3.2f); cabScale=new Vector3(1.4f,0.55f,1.6f); }
                else { pos=new Vector3(xE-2.2f,yBody,Mathf.Lerp(zMax,zMin,t)); bodyScale=new Vector3(1.6f,0.75f,3.2f); cabScale=new Vector3(1.4f,0.55f,1.6f); }
                vehicleBodyMatrices[i]=Matrix4x4.TRS(pos,Quaternion.identity,bodyScale);
                vehicleCabMatrices[i]=Matrix4x4.TRS(new Vector3(pos.x,yCab,pos.z),Quaternion.identity,cabScale);
            }
        }
        void BuildPerimeterRoads(Bounds b)
        {
            float y=b.min.y-0.06f,my=b.min.y-0.02f;
            float w=b.size.x+32f,d=b.size.z+32f;
            float zN=b.max.z+11f,zS=b.min.z-11f,xW=b.min.x-11f,xE=b.max.x+11f;
            roadMatrices=new[] {
                Matrix4x4.TRS(new Vector3(b.center.x,y,zN),Quaternion.identity,new Vector3(w,0.06f,10f)),
                Matrix4x4.TRS(new Vector3(b.center.x,y,zS),Quaternion.identity,new Vector3(w,0.06f,10f)),
                Matrix4x4.TRS(new Vector3(xW,y,b.center.z),Quaternion.identity,new Vector3(10f,0.06f,d)),
                Matrix4x4.TRS(new Vector3(xE,y,b.center.z),Quaternion.identity,new Vector3(10f,0.06f,d)),
            };
            const int dashesX=18,dashesZ=8;
            roadMarkingMatrices=new Matrix4x4[(dashesX+dashesZ)*2];
            int idx=0;
            for(int i=0;i<dashesX;i++)
            {
                float x=Mathf.Lerp(b.min.x-6f,b.max.x+6f,(i+0.5f)/dashesX);
                roadMarkingMatrices[idx++]=Matrix4x4.TRS(new Vector3(x,my,zN),Quaternion.identity,new Vector3(2.4f,0.08f,0.28f));
                roadMarkingMatrices[idx++]=Matrix4x4.TRS(new Vector3(x,my,zS),Quaternion.identity,new Vector3(2.4f,0.08f,0.28f));
            }
            for(int i=0;i<dashesZ;i++)
            {
                float z=Mathf.Lerp(b.min.z-6f,b.max.z+6f,(i+0.5f)/dashesZ);
                roadMarkingMatrices[idx++]=Matrix4x4.TRS(new Vector3(xW,my,z),Quaternion.identity,new Vector3(0.28f,0.08f,2.4f));
                roadMarkingMatrices[idx++]=Matrix4x4.TRS(new Vector3(xE,my,z),Quaternion.identity,new Vector3(0.28f,0.08f,2.4f));
            }
        }
        void BuildPerimeterTrees(Bounds b)
        {
            const int perLong=12,perShort=6,total=(perLong+perShort)*2;
            treeTrunkMatrices=new Matrix4x4[total];
            treeCanopyMatrices=new Matrix4x4[total];
            var rng=new System.Random(4096);
            int idx=0;
            float baseY=b.min.y;
            float x0=b.min.x-4.5f,x1=b.max.x+4.5f,z0=b.min.z-4.5f,z1=b.max.z+4.5f;
            for(int i=0;i<perLong;i++)
            {
                float t=(i+0.5f)/perLong;
                AddTree(ref idx,Mathf.Lerp(x0,x1,t),baseY,z0,rng);
                AddTree(ref idx,Mathf.Lerp(x0,x1,t),baseY,z1,rng);
            }
            for(int i=0;i<perShort;i++)
            {
                float t=(i+0.5f)/perShort;
                AddTree(ref idx,x0,baseY,Mathf.Lerp(z0+4f,z1-4f,t),rng);
                AddTree(ref idx,x1,baseY,Mathf.Lerp(z0+4f,z1-4f,t),rng);
            }
        }
        void AddTree(ref int idx,float x,float baseY,float z,System.Random rng)
        {
            float h=2.4f+(float)rng.NextDouble()*1.4f;
            float crown=2.6f+(float)rng.NextDouble()*1.1f;
            treeTrunkMatrices[idx]=Matrix4x4.TRS(new Vector3(x,baseY+h*0.5f,z),Quaternion.identity,new Vector3(0.38f,h,0.38f));
            treeCanopyMatrices[idx]=Matrix4x4.TRS(new Vector3(x,baseY+h+crown*0.32f,z),Quaternion.identity,Vector3.one*crown);
            idx++;
        }
        void BuildPerimeterLampsAndParks(Bounds b)
        {
            const int perLong=8,perShort=4,total=(perLong+perShort)*2;
            lampPostMatrices=new Matrix4x4[total];
            lampBulbMatrices=new Matrix4x4[total];
            int idx=0;
            float baseY=b.min.y;
            float x0=b.min.x-5.4f,x1=b.max.x+5.4f,z0=b.min.z-5.4f,z1=b.max.z+5.4f;
            for(int i=0;i<perLong;i++)
            {
                float t=(i+0.5f)/perLong;
                AddLamp(ref idx,Mathf.Lerp(x0+2f,x1-2f,t),baseY,z0);
                AddLamp(ref idx,Mathf.Lerp(x0+2f,x1-2f,t),baseY,z1);
            }
            for(int i=0;i<perShort;i++)
            {
                float t=(i+0.5f)/perShort;
                AddLamp(ref idx,x0,baseY,Mathf.Lerp(z0+3f,z1-3f,t));
                AddLamp(ref idx,x1,baseY,Mathf.Lerp(z0+3f,z1-3f,t));
            }
            parkStripMatrices=new[] {
                Matrix4x4.TRS(new Vector3(b.center.x,baseY+0.02f,b.max.z+4.5f),Quaternion.identity,new Vector3(b.size.x+6f,0.08f,2.2f)),
                Matrix4x4.TRS(new Vector3(b.center.x,baseY+0.02f,b.min.z-4.5f),Quaternion.identity,new Vector3(b.size.x+6f,0.08f,2.2f)),
            };
        }
        void BuildHorizonSkyline(Bounds b)
        {
            const int count=48;
            skylineMatrices=new Matrix4x4[count];
            var rng=new System.Random(11209);
            float baseY=b.min.y-0.1f;
            for(int i=0;i<count;i++)
            {
                float ang=(i/(float)count)*Mathf.PI*2f+((float)rng.NextDouble()-0.5f)*0.08f;
                float dist=175f+(float)rng.NextDouble()*165f;
                float h=12f+(float)rng.NextDouble()*44f;
                float w=12f+(float)rng.NextDouble()*18f;
                float d=12f+(float)rng.NextDouble()*18f;
                Vector3 pos=new Vector3(b.center.x+Mathf.Cos(ang)*dist,baseY+h*0.5f,b.center.z+Mathf.Sin(ang)*dist);
                skylineMatrices[i]=Matrix4x4.TRS(pos,Quaternion.Euler(0f,ang*Mathf.Rad2Deg,0f),new Vector3(w,h,d));
            }
        }
        void AddLamp(ref int idx,float x,float baseY,float z)
        {
            lampPostMatrices[idx]=Matrix4x4.TRS(new Vector3(x,baseY+1.75f,z),Quaternion.identity,new Vector3(0.18f,3.5f,0.18f));
            lampBulbMatrices[idx]=Matrix4x4.TRS(new Vector3(x,baseY+3.65f,z),Quaternion.identity,new Vector3(0.45f,0.45f,0.45f));
            idx++;
        }
        static float HudScale()=>Mathf.Max(1,Screen.width/1100f);
        void UpdateLayout()
        {
            if(layoutWidth==Screen.width&&layoutHeight==Screen.height) return;
            layoutWidth=Screen.width;layoutHeight=Screen.height;
            sceneCamera.rect=new Rect(0,0,1,1);
            sceneCamera.ResetAspect();orbit?.ResizeIfNeeded();
        }
        bool OverHud(Vector2 position)=>UiHitTest!=null&&UiHitTest(position);
        bool PointerOverHud()
        {
            if(tap.UiCaptured||pointerUiCapture) return true;
            for(int i=0;i<Input.touchCount;i++) if(OverHud(Input.GetTouch(i).position)) return true;
            return OverHud(Input.mousePosition);
        }
        void ReadTap()
        {
            double now=Time.realtimeSinceStartupAsDouble;
            if(Input.touchCount==0&&!Input.GetMouseButton(0)) pointerUiCapture=false;
            for(int i=0;i<Input.touchCount;i++) if(Input.GetTouch(i).phase==TouchPhase.Began&&OverHud(Input.GetTouch(i).position)) pointerUiCapture=true;
            if(Input.GetMouseButtonDown(0)&&OverHud(Input.mousePosition)) pointerUiCapture=true;
            if(Input.touchCount>1) {tap.Cancel();return;}
            if(Input.touchCount==1)
            {
                var t=Input.GetTouch(0);Vector2 logical=t.position/HudScale();bool ui=OverHud(t.position);
                if(t.phase==TouchPhase.Began) tap.Begin(t.fingerId,logical,now,ui);
                else if(t.phase==TouchPhase.Moved||t.phase==TouchPhase.Stationary) tap.Move(t.fingerId,logical,ui);
                else if(t.phase==TouchPhase.Ended) {if(tap.End(t.fingerId,logical,now,ui)) InspectScreenPoint(t.position);}
                else tap.Cancel();
            }
            else
            {
                Vector2 position=Input.mousePosition,logical=position/HudScale();bool ui=OverHud(position);
                if(Input.GetMouseButtonDown(1)||Input.GetMouseButtonDown(2)) tap.Cancel();
                if(Input.GetMouseButtonDown(0)) tap.Begin(-1,logical,now,ui);
                if(Input.GetMouseButton(0)) tap.Move(-1,logical,ui);
                if(Input.GetMouseButtonUp(0)&&tap.End(-1,logical,now,ui)) InspectScreenPoint(position);
            }
        }
        public bool InspectScreenPoint(Vector2 position)
        {
            if(host==null||OverHud(position)||!sceneCamera.pixelRect.Contains(position)) return false;
            if(InCosmicScale) {ClearInspection();notice=cosmicView.DisplayName;return false;}
            if(InSolarSystem)
            {
                ClearInspection();
                uint prev=solarSystem.SelectedBodyId;
                if(solarSystem.TryPickBody(sceneCamera.ScreenPointToRay(position),out var picked))
                {
                    if(picked.Id==prev&&picked.Id==3)
                    {
                        SwitchToPlanetGlobe();
                        return true;
                    }
                    notice="Solar · "+picked.NameText()+" · "+picked.DistanceSunAu.ToString("F2",CultureInfo.InvariantCulture)+" AU · "+picked.OrbitalSpeedKms.ToString("F1",CultureInfo.InvariantCulture)+" km/s"+(picked.Id==3?" (tap again to enter Earth)":"");
                    return true;
                }
                var s=solarSystem.LastSummary;
                notice="Solar System · Day "+s.Day+" · "+s.BodyCount+" bodies · Flux "+s.SolarFluxWm2.ToString("F0",CultureInfo.InvariantCulture)+" W/m2";
                return false;
            }
            if(InPlanetGlobe)
            {
                ClearInspection();
                uint prev=planetGlobe.SelectedCityId;
                if(planetGlobe.TryPickCity(sceneCamera.ScreenPointToRay(position),out var picked))
                {
                    if(picked.Id==prev&&picked.PlayableTile!=0)
                    {
                        EnterFocusedCity();
                        return true;
                    }
                    notice="Earth · "+picked.NameText()+(picked.PlayableTile!=0?" (zoom in or tap again to enter)":" (global macro city)");
                    return true;
                }
                var s=planetGlobe.LastSummary;
                notice="Planet Earth · Day "+s.Day+" · Order "+s.GlobalOrder;
                return false;
            }
            if(InGlobalRegion)
            {
                ClearInspection();
                if(regionRenderer.TryPickBuilding(sceneCamera.ScreenPointToRay(position),out ulong bid))
                {
                    regionRenderer.SelectedBuildingId=bid;
                    notice=regionRenderer.ActiveCityName+" · Target building #"+bid;
                    return true;
                }
                var s=regionRenderer.LastSummary;
                notice=regionRenderer.ActiveCityName+" · "+s.TotalResidents+" residents · Order "+s.OrderScore;
                return false;
            }
            if(!picker.TryPick(sceneCamera.ScreenPointToRay(position),frame,out var hit)) {ClearInspection();return false;}
            if(hit.Id==0) {ClearInspection();notice="Source context BIN "+hit.Bin+"; no simulated population.";return false;}
            try
            {
                InspectionQueries++;var sample=host.Inspect(hit.Id);string text=SliceInspectionText.Format(sample);
                consequenceRoot=0;inspection=sample;inspectionText=text;notice="Tap again to refresh this snapshot.";
            }
            catch(Exception error) {Debug.LogWarning("Inspection failed: "+error.Message);notice="Couldn't inspect that right now.";return false;}
            Inspected?.Invoke(inspection);return true;
        }
        public void ClearInspection() {consequenceRoot=0;inspection=null;inspectionText="";}
        /// <summary>Refresh-only query of an applied root; never reapplies. The root's tag picks the
        /// paired illness path (13) or the root-only path for bless, storm and gathering (ADR0038 §7).</summary>
        public SliceConsequences Consequences(ulong subject,ulong root,ushort rootTag=13)
        {
            if(host==null||root==0) throw new InvalidOperationException("No applied intervention.");
            return rootTag==13?host.Illness(subject,root).Consequences:host.Consequences(root);
        }
        /// <summary>The current faith and daily-goal snapshot.</summary>
        public SliceGod God() {if(host==null) throw new InvalidOperationException("No slice.");return host.God();}
        /// <summary>One cast each; returns the root, throws on rejection like the illness action.</summary>
        public ulong Bless(ulong resident) {if(host==null) throw new InvalidOperationException("No slice.");return host.Bless(resident);}
        public ulong Storm(ulong durationUs)
        {
            if(host==null) throw new InvalidOperationException("No slice.");
            ulong root=host.Storm(durationUs);
            weatherStormUntil=Time.realtimeSinceStartupAsDouble+Math.Max(5.0,Math.Min(18.0,durationUs/1_000_000.0*0.25));
            return root;
        }
        public ulong Gather(ulong building,ulong durationUs) {if(host==null) throw new InvalidOperationException("No slice.");return host.Gather(building,durationUs);}
        public ulong Whisper(ulong resident,bool positive) {if(host==null) throw new InvalidOperationException("No slice.");return host.Whisper(resident,positive);}
        /// <summary>Display name for another resident; does not change the current selection.</summary>
        public string ResidentName(ulong id)
        {
            if(host==null) return "Someone";
            try {var r=host.Inspect(id);return r.Kind==1?r.GivenName+" "+r.FamilyName:"Someone";}
            catch(Exception) {return "Someone";}
        }
        /// <summary>One explicit action; refresh keeps the same root and never reapplies illness.</summary>
        public bool InspectIllness()
        {
            if(host==null||inspection==null||inspection.Kind!=1) return false;
            try {
                bool applied=consequenceRoot==0;var sample=host.Illness(inspection.Id,consequenceRoot);
                string text=SliceInspectionText.Consequences(sample);
                inspection=sample.Inspection;consequenceRoot=sample.Consequences.Root;inspectionText=text;
                notice="Tap the person to return to their details.";
                if(applied) Cast?.Invoke(inspection.Id,consequenceRoot);return true;
            } catch(Exception error) {Debug.LogWarning("Illness action failed: "+error.Message);notice="That curse couldn't be cast right now.";return false;}
        }
        bool webStreetApplied,tilesBehind;
        CameraClearFlags tilesSavedClear;Color tilesSavedBackground;
        /// <summary>Whether the page draws the photoreal tiles behind the (then transparent) canvas this frame.</summary>
        public static bool TilesDrawnByPage(bool tilesArePrimary,bool inSpaceTier) => tilesArePrimary&&!inSpaceTier;
        /// <summary>Browser build: push Unity's camera to the tiles page every frame and clear transparent while it shows.</summary>
        void LateUpdate()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if(host==null||sceneCamera==null||earthBackdrop==null||!earthBackdrop.HasToken) return;
            bool behind=TilesDrawnByPage(TilesArePrimary,InPlanetGlobe||InSolarSystem||InCosmicScale);
            if(behind&&!tilesBehind)
            {
                tilesSavedClear=sceneCamera.clearFlags;tilesSavedBackground=sceneCamera.backgroundColor;
                WebTilesBridge.SetTransparentClear(true);
            }
            else if(!behind&&tilesBehind)
            {
                WebTilesBridge.SetTransparentClear(false);
                // Space tiers set their own solid background; only undo what the tiles set.
                if(sceneCamera.clearFlags==CameraClearFlags.SolidColor&&sceneCamera.backgroundColor.a==0f)
                {sceneCamera.clearFlags=tilesSavedClear;sceneCamera.backgroundColor=tilesSavedBackground;}
            }
            tilesBehind=behind;
            if(behind){sceneCamera.clearFlags=CameraClearFlags.SolidColor;sceneCamera.backgroundColor=new Color(0f,0f,0f,0f);}
            WebTilesBridge.SendPose(sceneCamera,behind);
#endif
        }
        void Update()
        {
            if(host==null) return;if(host.Failure!=null) throw new InvalidOperationException("Real slice worker stopped.",host.Failure);
            UpdateLayout();ReadTap();
            if(scaleCrossfade>0f) scaleCrossfade=Mathf.Max(0f,scaleCrossfade-Time.unscaledDeltaTime*3.8f);
            if(planetAngleEasing)
            {
                if(orbit.Easing) orbit.StepEase(Time.realtimeSinceStartupAsDouble,t=>{float u=Mathf.Clamp01((float)(t/0.45));return u*u*(3f-2f*u);},0.45);
                if(!orbit.Easing) planetAngleEasing=false;
            }
            if(Input.mouseScrollDelta.y!=0||Input.touchCount>0) CancelScaleEase();
            if(scaleEasing)
            {
                float t=Mathf.Clamp01((float)((Time.realtimeSinceStartupAsDouble-scaleEaseStart)/scaleEaseDuration));
                float s=t*t*(3f-2f*t);
                SetScaleLogMeters(Mathf.Lerp(scaleEaseFrom,scaleEaseTo,s));
                if(t>=1f) scaleEasing=false;
            }
            orbit.Update(PointerOverHud());
            if(IsWeatherStormActive&&!InPlanetGlobe&&!InSolarSystem) StepWeather(Time.unscaledDeltaTime);
            if(!scaleEasing) StepScaleTransitions();
            if(InCosmicScale||InSolarSystem||InPlanetGlobe)
            {
                DrawInstances();
            }
            else if(InGlobalRegion)
            {
                if(streetRequested) TryEnterRegionStreet();
                FollowStreetResident();
                if(orbit.TryInterest(Time.realtimeSinceStartupAsDouble,out var regionTarget,out double regionRadius))
                    regionRenderer.SetCamera(regionTarget.x,regionTarget.z,regionRadius);
                float night=frame.Sky.Supported?Mathf.Clamp01((6f-(float)frame.Sky.ElevationDegrees)/14f):0.25f;
                SyncCityBuildingLighting();
                if(regionBuildingMaterials!=null)
                {
                    Color winGlow=new Color(0.32f,0.24f,0.10f)*night;
                    for(int i=0;i<regionBuildingMaterials.Length;i++) if(regionBuildingMaterials[i]!=null) regionBuildingMaterials[i].SetColor("_EmissionColor",winGlow);
                }
                if(lampBulbMaterial!=null) lampBulbMaterial.SetColor("_EmissionColor",new Color(0.95f,0.75f,0.32f)*(0.25f+night*1.4f));
                DrawInstances();
            }
            else
            {
                if(streetRequested) {if(TilesArePrimary) TryEnterTilesStreet();else TryFocusStreetResident();}
                FollowStreetResident();
                if(orbit.TryInterest(Time.realtimeSinceStartupAsDouble,out var target,out double radius)) host.SetCamera(target,radius);
                LastFillMs=host.Fill(frame,out var stats);LastAdvance=stats;calendar.Apply(frame.Sky);SyncCityBuildingLighting();
                if(frame.Scale>0) StepTraffic(Time.unscaledDeltaTime*Mathf.Min(frame.Scale,10f));
                float night=frame.Sky.Supported?Mathf.Clamp01((6f-(float)frame.Sky.ElevationDegrees)/14f):0f;
                if(staticMaterials!=null)
                {
                    Color winGlow=new Color(0.32f,0.24f,0.10f)*night;
                    for(int i=1;i<staticMaterials.Length;i++) if(staticMaterials[i]!=null) staticMaterials[i].SetColor("_EmissionColor",winGlow);
                }
                if(lampBulbMaterial!=null) lampBulbMaterial.SetColor("_EmissionColor",new Color(0.95f,0.75f,0.32f)*(0.2f+night*1.5f));
                DrawInstances();
                double now=Time.realtimeSinceStartupAsDouble,frameMs=Time.unscaledDeltaTime*1000.0;
                windowFrames++;frameSum+=frameMs;frameMax=Math.Max(frameMax,frameMs);fillSum+=LastFillMs;applySum+=stats.ApplyTotalMs;applyMax=Math.Max(applyMax,stats.MaxApplyMs);
                if(now>=nextStatus)
                {
                    meanFrame=(float)(frameSum/Math.Max(1,windowFrames));maxFrame=(float)frameMax;meanFill=(float)(fillSum/Math.Max(1,windowFrames));fps=meanFrame>0?1000/meanFrame:0;
                    meanApply=frame.Tick==tickStart?0:(float)(applySum/(frame.Tick-tickStart));maxApply=(float)applyMax;RefreshStatus();
                    windowFrames=0;frameSum=frameMax=fillSum=applySum=applyMax=0;tickStart=frame.Tick;nextStatus=now+0.5;
                }
                if(log!=null&&now>=nextLog) {WriteCsv(now);nextLog=now+1;}
            }
            if(saving&&host!=null)
            {
                uint saveStatus=host.SaveStatus();
                if(saveStatus==0)
                {
#if UNITY_WEBGL && !UNITY_EDITOR
                    // Browser completion is delivered by IndexedDB, never by MEMFS alone.
                    if(!browserFlushPending)
                    {
                        browserFlushPending=true;notice="Saving to browser storage…";
                        WorldSimFlushSave(SavePath,gameObject.name);
                    }
#else
                    saving=false;
                    notice="Saved slice to "+Path.GetFileName(SavePath);
#endif
                }
                else if(saveStatus!=NativeSlice.SaveInProgress)
                {
                    saving=false;
                    notice="Background save failed (code "+saveStatus+")";
                }
            }
        }
        /// <summary>Only cached geometry and value/matrix arrays enter the warmed render path.</summary>
        public void DrawInstances()
        {
            if(host==null||residentMaterial==null) return;
            if(cosmicView!=null&&cosmicView.Active)
            {
                Material cCore=cosmicView.Tier==CosmicTier.MicroPathogen?hostCellMaterial:galaxyCoreMaterial;
                Material cArm=cosmicView.Tier==CosmicTier.MicroPathogen?virusCapsidMaterial:galaxyArmMaterial;
                cosmicView.TickAndDraw(regionScale,Time.unscaledDeltaTime,SpaceDrawBounds,globeMesh,barMesh,cCore,cArm,cosmicWebNodeMaterial,cosmicWebFilamentMaterial,planetPlayableMaterial,starMaterial,starMatrices);
                return;
            }
            if(solarSystem!=null&&solarSystem.Active)
            {
                solarSystem.TickAndDraw(regionScale,Time.unscaledDeltaTime,SpaceDrawBounds,globeMesh,solarBodyMaterials,orbitRingMesh,orbitMaterial,saturnRingMesh,saturnRingMaterial,barMesh,starMaterial,starMatrices,selectionHighlightMaterial,sunHaloMaterial);
                return;
            }
            if(planetGlobe!=null&&planetGlobe.Active)
            {
                planetGlobe.TickAndDraw(regionScale,Time.unscaledDeltaTime,SpaceDrawBounds,globeMesh,globeMaterial,barMesh,planetPlayableMaterial,planetNormalMaterial,planetCrisisMaterial,planetCorridorMaterial,starMaterial,starMatrices,orbitRingMesh,selectionHighlightMaterial,atmosphereMaterial,planetCloudMaterial,planetHazardMaterial);
                return;
            }
            if(regionRenderer!=null&&regionRenderer.Active)
            {
                regionRenderer.ProceduralSceneryHidden=TilesArePrimary;
                regionRenderer.TickAndDraw(regionScale,Time.unscaledDeltaTime,SpaceDrawBounds,barMesh,regionBuildingMaterials,regionGroundMaterial,capsuleMesh,residentMaterial,orbitRingMesh,selectionHighlightMaterial,globeMesh,roadMaterial,roadMarkingMaterial,treeTrunkMaterial,treeCanopyMaterial,rooftopMaterial,vehicleBodyMaterial,vehicleCabMaterial,landmarkMaterial,lampPostMaterial,lampBulbMaterial);
                DrawWeatherParticles();
                return;
            }
            bool proceduralCity=!TilesArePrimary;
            if(proceduralCity&&roadMaterial!=null&&roadMarkingMaterial!=null&&barMesh!=null&&roadMatrices!=null&&roadMarkingMatrices!=null)
            {
                var rp=new RenderParams(roadMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=true};
                Graphics.RenderMeshInstanced(rp,barMesh,0,roadMatrices,roadMatrices.Length);
                var mp=new RenderParams(roadMarkingMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
                Graphics.RenderMeshInstanced(mp,barMesh,0,roadMarkingMatrices,roadMarkingMatrices.Length);
            }
            if(proceduralCity&&sidewalkMaterial!=null&&barMesh!=null)
            {
                var sp=new RenderParams(sidewalkMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=true};
                Graphics.RenderMeshInstanced(sp,barMesh,0,sidewalkMatrix,1);
            }
            if(proceduralCity&&skylineMaterial!=null&&barMesh!=null&&skylineMatrices!=null&&skylineMatrices.Length>0)
            {
                var skp=new RenderParams(skylineMaterial) {worldBounds=SpaceDrawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=true};
                Graphics.RenderMeshInstanced(skp,barMesh,0,skylineMatrices,skylineMatrices.Length);
            }
            if(proceduralCity&&parkLawnMaterial!=null&&barMesh!=null&&parkStripMatrices!=null&&parkStripMatrices.Length>0)
            {
                var plp=new RenderParams(parkLawnMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=true};
                Graphics.RenderMeshInstanced(plp,barMesh,0,parkStripMatrices,parkStripMatrices.Length);
            }
            if(proceduralCity&&lampPostMaterial!=null&&lampBulbMaterial!=null&&barMesh!=null&&lampPostMatrices!=null&&lampBulbMatrices!=null)
            {
                var lpp=new RenderParams(lampPostMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
                Graphics.RenderMeshInstanced(lpp,barMesh,0,lampPostMatrices,lampPostMatrices.Length);
                var lbp=new RenderParams(lampBulbMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
                Graphics.RenderMeshInstanced(lbp,globeMesh!=null?globeMesh:barMesh,0,lampBulbMatrices,lampBulbMatrices.Length);
            }
            if(proceduralCity&&treeTrunkMaterial!=null&&treeCanopyMaterial!=null&&treeTrunkMatrices!=null&&treeCanopyMatrices!=null)
            {
                var tp=new RenderParams(treeTrunkMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.On,receiveShadows=true};
                Graphics.RenderMeshInstanced(tp,barMesh,0,treeTrunkMatrices,treeTrunkMatrices.Length);
                var cp=new RenderParams(treeCanopyMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.On,receiveShadows=true};
                Graphics.RenderMeshInstanced(cp,globeMesh,0,treeCanopyMatrices,treeCanopyMatrices.Length);
            }
            if(proceduralCity&&rooftopMaterial!=null&&barMesh!=null&&rooftopMatrices!=null&&rooftopMatrices.Length>0)
            {
                var rtp=new RenderParams(rooftopMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.On,receiveShadows=true};
                Graphics.RenderMeshInstanced(rtp,barMesh,0,rooftopMatrices,rooftopMatrices.Length);
            }
            if(proceduralCity&&vehicleBodyMaterial!=null&&vehicleCabMaterial!=null&&barMesh!=null&&vehicleBodyMatrices!=null&&vehicleCabMatrices!=null)
            {
                var vbp=new RenderParams(vehicleBodyMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.On,receiveShadows=true};
                Graphics.RenderMeshInstanced(vbp,barMesh,0,vehicleBodyMatrices,vehicleBodyMatrices.Length);
                var vcp=new RenderParams(vehicleCabMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
                Graphics.RenderMeshInstanced(vcp,barMesh,0,vehicleCabMatrices,vehicleCabMatrices.Length);
            }
            if(frame.RenderedResidents>0)
            {
                var parameters=new RenderParams(residentMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.On,receiveShadows=false};
                Graphics.RenderMeshInstanced(parameters,capsuleMesh,0,frame.ResidentMatrices,frame.RenderedResidents);
            }
            int count=0;
            for(int i=0;i<SliceFrame.BuildingCount;i++)
            {
                var row=frame.Buildings[i];if(row.Mode==1||row.Occupancy==0) continue;
                var source=featured[i];float height=Mathf.Max(0.25f,row.Occupancy*0.25f);
                aggregateMatrices[count++]=Matrix4x4.TRS(new Vector3(source.Centroid.x,source.Height+height*0.5f+0.1f,source.Centroid.y),Quaternion.identity,new Vector3(0.6f,height,0.6f));
            }
            if(count>0)
            {
                var parameters=new RenderParams(aggregateMaterial) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
                Graphics.RenderMeshInstanced(parameters,barMesh,0,aggregateMatrices,count);
            }
            DrawWeatherParticles();
        }
        void StepWeather(float dt)
        {
            Vector3 center=orbit!=null?orbit.Target:Vector3.zero;
            for(int i=0;i<WeatherParticleCount;i++)
            {
                weatherHeights[i]-=dt*(18f+(i%5)*3f);
                if(weatherHeights[i]<0.5f) weatherHeights[i]+=36f;
                weatherMatrices[i]=Matrix4x4.TRS(
                    new Vector3(center.x+weatherOffsetsX[i],weatherHeights[i],center.z+weatherOffsetsZ[i]),
                    Quaternion.Euler(0f,0f,8f),
                    new Vector3(0.08f,1.4f,0.08f));
            }
        }
        void DrawWeatherParticles()
        {
            if(!IsWeatherStormActive||weatherMaterial==null||barMesh==null) return;
            var wp=new RenderParams(weatherMaterial) {worldBounds=SpaceDrawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
            Graphics.RenderMeshInstanced(wp,barMesh,0,weatherMatrices,WeatherParticleCount);
        }
        /// <summary>First request a real local view; then focus an actually published perimeter walker.</summary>
        public void RequestStreetView()
        {
            if(host==null) return;
            streetFollowId=0;
            if(InGlobalRegion||TilesArePrimary)
            {
                // Real tiles (or a Global City): orbit-follow a resident at head height, no Bay Ridge block assumption.
                // The core only publishes individual residents near the camera, so a city view first moves in on the busiest block.
                if(!InGlobalRegion)
                {
                    orbit.Reset();
                    Vector3 prime=host.Geometry.Bounds.center;
                    foreach(var row in host.Geometry.Buildings) if(row.Bin==3153706) {prime=new Vector3(row.Centroid.x,0,row.Centroid.y);break;}
                    orbit.SetView(new Vector3(prime.x,0.85f,prime.z),150,25,60);
                }
                streetRequested=true;notice=frame.Scale>10&&!InGlobalRegion?"Select x1 or x10 for nearby detail.":"Finding a resident…";return;
            }
            foreach(var row in host.Geometry.Buildings) if(row.Bin==3153706) {orbit.SetView(new Vector3(row.Centroid.x,0.85f,row.Centroid.y),150,25,60);break;}
            streetRequested=true;notice=frame.Scale==0?"Paused: resume x1 for nearby detail.":frame.Scale>10?"Select x1 or x10 for nearby detail.":"Waiting for a local walker…";
        }
        bool TryFocusStreetResident()
        {
            if(frame.Scale>10) return false;
            Bounds bounds=host.Geometry.Bounds;
            for(int i=0;i<frame.Population;i++)
            {
                var r=frame.Residents[i];if(r.Location!=1||r.Activity!=1) continue;
                Vector3 p=r.Foot;
                if(p.x>=bounds.min.x-1&&p.x<=bounds.max.x+1&&p.z>=bounds.min.z-1&&p.z<=bounds.max.z+1) continue;
                SliceBuilding node=default;for(int j=0;j<SliceFrame.BuildingCount;j++) if(featured[j].Id==r.Governing) {node=featured[j];break;}
                Vector3 toNode=new Vector3(node.Centroid.x-p.x,0,node.Centroid.y-p.z);float distance=toNode.magnitude;
                if(distance<0.001f||distance>30) continue;
                Vector3 direction=toNode/distance;
                // Keep the governing node inside the20m interest circle while
                // looking from outside the block toward the actual person.
                Vector3 target=p+direction*Mathf.Max(0,distance-19);target.y=0.85f;
                orbit.SetView(target,Mathf.Max(12,distance-19+8),Mathf.Atan2(direction.x,direction.z)*Mathf.Rad2Deg,8);
                streetRequested=false;notice="Street view: local resident "+r.Id;return true;
            }
            return false;
        }
        /// <summary>Nearest visible resident to <paramref name="near"/>, walkers first; false when none is out on the street.</summary>
        public static bool PickStreetResident(SliceResident[] residents,int count,Vector3 near,out SliceResident pick)
        {
            pick=default;float best=float.MaxValue;bool found=false,walker=false;
            for(int i=0;i<count;i++)
            {
                var r=residents[i];if(r.Location!=1) continue;
                bool w=r.Activity==1;float d=(r.Foot-near).sqrMagnitude;
                if(found&&((walker&&!w)||(walker==w&&d>=best))) continue;
                pick=r;best=d;found=true;walker=w;
            }
            return found;
        }
        bool TryEnterTilesStreet()
        {
            if(frame.Scale>10) return false;
            if(!PickStreetResident(frame.Residents,frame.Population,orbit.Target,out var r)) return false;
            streetFollowId=r.Id;orbit.EnterStreet(r.Foot,orbit.Yaw);
            streetRequested=false;notice="Street view: resident "+r.Id+" · drag to orbit, pinch to zoom, Overview to leave";return true;
        }
        bool TryEnterRegionStreet()
        {
            if(!regionRenderer.TryNearestAgent(orbit.Target,out ulong id,out Vector3 foot)) return false;
            streetFollowId=id;orbit.EnterStreet(foot,orbit.Yaw);
            streetRequested=false;notice=regionRenderer.ActiveCityName+" · street view: resident "+id+" · Overview to leave";return true;
        }
        /// <summary>Keeps the street camera on its resident, at the resident's own ground height; picks another walker if they go indoors.</summary>
        void FollowStreetResident()
        {
            if(streetFollowId==0) return;
            if(!orbit.StreetMode) {streetFollowId=0;return;}
            if(!orbit.StreetFollowing) {streetFollowId=0;return;}
            Vector3 foot=default;bool found=false;
            if(InGlobalRegion) found=regionRenderer.TryGetAgentFoot(streetFollowId,out foot);
            else for(int i=0;i<frame.Population;i++) if(frame.Residents[i].Id==streetFollowId) {found=frame.Residents[i].Location==1;foot=frame.Residents[i].Foot;break;}
            if(found) {orbit.FollowStreet(foot);if(TilesArePrimary) earthBackdrop.AlignGroundNear(foot.x,foot.z);}
            else {streetFollowId=0;streetRequested=true;notice="Resident went indoors; finding another…";}
        }
        public void SetSpeed(uint scale)
        {
            if(host==null) throw new InvalidOperationException("No real slice.");
            regionScale=scale;
            host.SetScale(scale);
            if(streetRequested) notice=scale==0?"Paused: resume x1 for nearby detail.":scale>10?"Select x1 or x10 for nearby detail.":"Waiting for a local walker…";
        }
        /// <summary>Leaves the street camera for good (tier change): clears follow state, the street zoom limits and the street ground.</summary>
        void LeaveStreet() {streetRequested=false;streetFollowId=0;orbit?.ExitStreet();earthBackdrop?.RestoreOriginGround();}
        public void ResetView() {streetRequested=false;streetFollowId=0;notice="";earthBackdrop?.RestoreOriginGround();orbit?.Reset();}
        public void StepScaleTransitions(bool bypassCooldown=false)
        {
            if(orbit==null) return;
            double nowTime=Time.realtimeSinceStartupAsDouble;
            if(!bypassCooldown&&nowTime<scaleTransitionLockUntil) return;
            bool nativeOptical=Math.Abs(tierOpticalScale-1.0)<1e-4;
            if(!nativeOptical)
            {
                float logM=ScaleLogMeters;
                if(InCosmicScale)
                {
                    if(cosmicView.Tier==CosmicTier.MicroPathogen) { if(logM>=0.6f) SetScaleLogMeters(logM); }
                    else if(cosmicView.Tier==CosmicTier.ObservableUniverse) { if(logM<22.5f) SetScaleLogMeters(logM); }
                    else { if(logM<16.0f||logM>=22.5f) SetScaleLogMeters(logM); }
                }
                else if(InSolarSystem) { if(logM<9.5f||logM>=16.0f) SetScaleLogMeters(logM); }
                else if(InPlanetGlobe) { if(logM<4.8f||logM>=9.5f) SetScaleLogMeters(logM); }
                else { if(logM<0.6f||logM>=4.8f) SetScaleLogMeters(logM); }
                return;
            }
            if(InCosmicScale)
            {
                if(cosmicView.Tier==CosmicTier.MicroPathogen)
                {
                    if(orbit.Distance>=225f)
                    {
                        ReturnToBayRidge();
                        orbit.SetView(orbit.Target,18f,orbit.Yaw,45f);
                        scaleTransitionLockUntil=nowTime+0.35;
                    }
                }
                else if(orbit.Distance<=42f)
                {
                    if(cosmicView.Tier==CosmicTier.ObservableUniverse)
                    {
                        SwitchToCosmic(CosmicTier.MilkyWay);
                        orbit.SetView(Vector3.zero,195f,orbit.Yaw,orbit.Pitch);
                    }
                    else
                    {
                        SwitchToSolarSystem();
                        orbit.SetView(Vector3.zero,205f,orbit.Yaw,35f);
                    }
                    scaleTransitionLockUntil=nowTime+0.35;
                }
                else if(orbit.Distance>=225f)
                {
                    if(cosmicView.Tier==CosmicTier.MilkyWay)
                    {
                        SwitchToCosmic(CosmicTier.ObservableUniverse);
                        orbit.SetView(Vector3.zero,110f,orbit.Yaw,orbit.Pitch);
                        scaleTransitionLockUntil=nowTime+0.35;
                    }
                    else
                    {
                        orbit.SetView(orbit.Target,225f,orbit.Yaw,orbit.Pitch);
                    }
                }
            }
            else if(InSolarSystem)
            {
                if(orbit.Distance<=42f)
                {
                    SwitchToPlanetGlobe();
                    orbit.SetView(Vector3.zero,155f,orbit.Yaw,orbit.Pitch);
                    scaleTransitionLockUntil=nowTime+0.35;
                }
                else if(orbit.Distance>=242f)
                {
                    SwitchToCosmic(CosmicTier.MilkyWay);
                    orbit.SetView(Vector3.zero,110f,orbit.Yaw,38f);
                    scaleTransitionLockUntil=nowTime+0.35;
                }
            }
            else if(InPlanetGlobe)
            {
                if(orbit.Distance<=58f)
                {
                    if(planetGlobe.SelectedCity.PlayableTile!=0)
                    {
                        EnterFocusedCity();
                        orbit.SetView(orbit.Target,240f,orbit.Yaw,60f);
                    }
                    else
                    {
                        notice=planetGlobe.SelectedCityName+" is macro-only; select a cyan playable city to enter.";
                        orbit.SetView(Vector3.zero,62f,orbit.Yaw,orbit.Pitch);
                    }
                    scaleTransitionLockUntil=nowTime+0.35;
                }
                else if(orbit.Distance>=230f)
                {
                    SwitchToSolarSystem();
                    orbit.SetView(Vector3.zero,115f,orbit.Yaw,35f);
                    scaleTransitionLockUntil=nowTime+0.35;
                }
            }
            else if(orbit.Distance>=520f)
            {
                SwitchToPlanetGlobe();
                orbit.SetView(Vector3.zero,125f,orbit.Yaw,25f);
                scaleTransitionLockUntil=nowTime+0.35;
            }
            else if(orbit.Distance<=5.5f&&!InGlobalRegion)
            {
                SwitchToCosmic(CosmicTier.MicroPathogen);
                orbit.SetView(Vector3.zero,165f,orbit.Yaw,25f);
                scaleTransitionLockUntil=nowTime+0.35;
            }
        }
        void SetSpaceBackdrop(bool space)
        {
            RenderSettings.fog=!space;
            if(orbit!=null) orbit.MinPitch=space?-75f:8f;
            if(space)
            {
                Light sun=RenderSettings.sun;
                if(sun!=null) { sun.enabled=true; sun.transform.rotation=Quaternion.Euler(22f,-35f,0f); sun.intensity=1.25f; sun.color=Color.white; }
                RenderSettings.ambientMode=AmbientMode.Trilight;
                RenderSettings.ambientSkyColor=new Color(0.24f,0.28f,0.36f);
                RenderSettings.ambientEquatorColor=new Color(0.18f,0.22f,0.30f);
                RenderSettings.ambientGroundColor=new Color(0.10f,0.12f,0.18f);
                if(sceneCamera!=null) { sceneCamera.clearFlags=CameraClearFlags.SolidColor; sceneCamera.backgroundColor=new Color(0.015f,0.022f,0.045f,1f); }
            }
            else
            {
                if(sceneCamera!=null) sceneCamera.clearFlags=CameraClearFlags.Skybox;
                if(calendar!=null&&host!=null) calendar.Apply(frame.Sky);
            }
        }
        public void EnterFocusedCity()
        {
            if(!InPlanetGlobe) return;
            var city=planetGlobe.SelectedCity;
            if(city.PlayableTile==0)
            {
                notice=city.NameText()+" is macro-only; select a cyan playable city to enter.";
                return;
            }
            if(city.Id==1) ReturnToBayRidge();
            else SwitchToRegion(city.RegionIdText(),city.NameText());
        }
        public bool SwitchToRegion(string resourceName,string displayName)
        {
            if(host==null) return false;
            LeaveStreet();
            tierOpticalScale=1.0;
            bool wasInSubMode=InGlobalRegion||InPlanetGlobe||InSolarSystem||InCosmicScale;
            cosmicView?.Unload();
            planetGlobe?.Unload();
            solarSystem?.Unload();
            SetSpaceBackdrop(false);
            regionRenderer??=new RegionRenderer();
            long start=NativeWorld.UtcToSim(StartYear,(uint)StartMonth,(uint)StartDay,(uint)StartHourUtc,(uint)StartMinuteUtc,(uint)StartSecondUtc);
            if(!regionRenderer.LoadCity(resourceName,displayName,unchecked((ulong)Seed),start)) return false;
            RegionRenderer.GetCityPalette(resourceName,out var res,out var com,out var mix,out var civ,out var lmk,out var gnd);
            if(regionBuildingMaterials!=null&&regionBuildingMaterials.Length>=4)
            {
                regionBuildingMaterials[0].color=res;regionBuildingMaterials[1].color=com;
                regionBuildingMaterials[2].color=mix;regionBuildingMaterials[3].color=civ;
            }
            if(landmarkMaterial!=null) landmarkMaterial.color=lmk;
            if(regionGroundMaterial!=null) regionGroundMaterial.color=gnd;
            if(!wasInSubMode) regionScale=frame.Scale;
            ClearInspection();
            if(staticRoot!=null) staticRoot.SetActive(false);
            if(groundRoot!=null) groundRoot.SetActive(false);
            var s=regionRenderer.LastSummary;
            earthBackdrop?.SetOrigin(s.OriginLatDeg,s.OriginLonDeg,0);
            ApplyCityView();
            planetAngleEasing=false;
            scaleCrossfade=0.55f;
            notice=displayName+" · "+s.TotalResidents+" residents (L1 "+s.L1Count+" / L2 "+s.L2Count+") · Order "+s.OrderScore;
            orbit?.Reset();
            return true;
        }
        public void ReturnToBayRidge()
        {
            LeaveStreet();
            tierOpticalScale=1.0;
            cosmicView?.Unload();
            solarSystem?.Unload();
            planetGlobe?.Unload();
            regionRenderer?.Unload();
            SetSpaceBackdrop(false);
            ClearInspection();
            planetAngleEasing=false;
            scaleCrossfade=0.55f;
            if(host!=null) earthBackdrop?.SetOrigin(host.Geometry.Latitude,host.Geometry.Longitude,host.Geometry.EllipsoidalHeight);
            ApplyCityView();
            notice="";
            orbit?.Reset();
        }
        public void SwitchToPlanetGlobe()
        {
            if(host==null) return;
            LeaveStreet();
            tierOpticalScale=1.0;
            bool wasInSubMode=InGlobalRegion||InPlanetGlobe||InSolarSystem||InCosmicScale;
            cosmicView?.Unload();
            solarSystem?.Unload();
            regionRenderer?.Unload();
            SetSpaceBackdrop(true);
            planetGlobe??=new PlanetGlobeView();
            long start=NativeWorld.UtcToSim(StartYear,(uint)StartMonth,(uint)StartDay,(uint)StartHourUtc,(uint)StartMinuteUtc,(uint)StartSecondUtc);
            planetGlobe.Load(unchecked((ulong)Seed),start);
            if(!wasInSubMode) regionScale=frame.Scale;
            ClearInspection();
            if(staticRoot!=null) staticRoot.SetActive(false);
            if(groundRoot!=null) groundRoot.SetActive(false);
            var s=planetGlobe.LastSummary;
            scaleCrossfade=0.55f;
            notice="Planet Earth · "+s.CityCount+" cities · "+(s.TotalPopulation/1_000_000.0).ToString("F1",CultureInfo.InvariantCulture)+"M pop · Order "+s.GlobalOrder;
            if(planetGlobe.TryGetSelectedCityAngles(out float yaw,out float pitch))
                orbit?.SetView(Vector3.zero,110f,yaw,pitch);
            else
                orbit?.SetView(Vector3.zero,110f,25f,25f);
        }
        public uint CyclePlanetCity()
        {
            if(!InPlanetGlobe) return 0;
            uint cid=planetGlobe.CycleSelectedCity();
            notice="Planet target · "+planetGlobe.SelectedCityName;
            if(planetGlobe.TryGetSelectedCityAngles(out float yaw,out float pitch)&&orbit!=null)
            {
                orbit.EaseTo(Vector3.zero,Mathf.Clamp(orbit.Distance,75f,165f),yaw,pitch,Time.realtimeSinceStartupAsDouble);
                planetAngleEasing=true;
            }
            return cid;
        }
        public void WarpPlanetDays(uint days)
        {
            if(!InPlanetGlobe) return;
            planetGlobe.StepDays(days);
            var s=planetGlobe.LastSummary;
            notice="Planet Earth · Day "+s.Day+" · Order "+s.GlobalOrder;
        }
        public ulong ApplyPlanetIntervention(uint kind,int param=30)
        {
            if(!InPlanetGlobe) return 0;
            ulong seq=planetGlobe.ApplyIntervention(kind,param);
            var s=planetGlobe.LastSummary;
            notice="Planet Earth · Day "+s.Day+" · Order "+s.GlobalOrder;
            return seq;
        }
        public void SwitchToSolarSystem()
        {
            if(host==null) return;
            LeaveStreet();
            tierOpticalScale=1.0;
            bool wasInSubMode=InGlobalRegion||InPlanetGlobe||InSolarSystem||InCosmicScale;
            cosmicView?.Unload();
            regionRenderer?.Unload();
            planetGlobe?.Unload();
            SetSpaceBackdrop(true);
            solarSystem??=new SolarSystemView();
            long start=NativeWorld.UtcToSim(StartYear,(uint)StartMonth,(uint)StartDay,(uint)StartHourUtc,(uint)StartMinuteUtc,(uint)StartSecondUtc);
            solarSystem.Load(unchecked((ulong)Seed),start);
            if(!wasInSubMode) regionScale=frame.Scale;
            ClearInspection();
            if(staticRoot!=null) staticRoot.SetActive(false);
            if(groundRoot!=null) groundRoot.SetActive(false);
            var s=solarSystem.LastSummary;
            scaleCrossfade=0.55f;
            notice="Solar System · "+s.BodyCount+" bodies · Flux "+s.SolarFluxWm2.ToString("F0",CultureInfo.InvariantCulture)+" W/m2";
            orbit?.SetView(Vector3.zero,120f,25f,35f);
        }
        public void SwitchToCosmic(CosmicTier tier)
        {
            if(host==null||tier==CosmicTier.None) return;
            LeaveStreet();
            tierOpticalScale=1.0;
            bool wasInSubMode=InGlobalRegion||InPlanetGlobe||InSolarSystem||InCosmicScale;
            cosmicView??=new CosmicScaleView();
            // Read the outbreak before the unloads below clear it: the micro tier's virus density follows it (ADR 0043).
            if(InPlanetGlobe&&planetGlobe.LastSummary.TotalPopulation>0)
                cosmicView.InfectionPrevalence=(float)((double)planetGlobe.Status.TotalInfected/planetGlobe.LastSummary.TotalPopulation);
            else if(InGlobalRegion&&regionRenderer.LastSummary.TotalResidents>0)
                cosmicView.InfectionPrevalence=(float)regionRenderer.LastSummary.SickCount/regionRenderer.LastSummary.TotalResidents;
            regionRenderer?.Unload();
            planetGlobe?.Unload();
            solarSystem?.Unload();
            SetSpaceBackdrop(true);
            cosmicView.Load(tier);
            if(!wasInSubMode) regionScale=frame.Scale;
            ClearInspection();
            if(staticRoot!=null) staticRoot.SetActive(false);
            if(groundRoot!=null) groundRoot.SetActive(false);
            scaleCrossfade=0.55f;
            if(tier==CosmicTier.MicroPathogen&&sceneCamera!=null) sceneCamera.backgroundColor=new Color(0.08f,0.02f,0.04f,1f);
            notice=tier==CosmicTier.MicroPathogen
                ?"Microscopic Scale · 100 nm pathogen & host cells · "+cosmicView.VisibleViruses+" virions ("+(cosmicView.InfectionPrevalence*100f).ToString("0.#")+"% infected)"
                :tier==CosmicTier.MilkyWay
                ?"Milky Way Galaxy · ~100–400B stars · 105,700 light-years across"
                :"Observable Universe · ~2 trillion galaxies · 93B light-years across";
            orbit?.SetView(Vector3.zero,120f,25f,38f);
        }
        public uint CycleSolarBody()
        {
            if(!InSolarSystem) return 0;
            uint bid=solarSystem.CycleSelectedBody();
            notice="Solar target · "+solarSystem.SelectedBodyName;
            return bid;
        }
        public void WarpSolarDays(uint days)
        {
            if(!InSolarSystem) return;
            solarSystem.StepDays(days);
            var s=solarSystem.LastSummary;
            notice="Solar System · Day "+s.Day+" · Flux "+s.SolarFluxWm2.ToString("F0",CultureInfo.InvariantCulture)+" W/m2";
        }
        public ulong ApplySolarIntervention(uint kind,int param=0)
        {
            if(!InSolarSystem) return 0;
            ulong seq=solarSystem.ApplyIntervention(kind,param);
            var s=solarSystem.LastSummary;
            notice="Solar System · Day "+s.Day+" · Flux "+s.SolarFluxWm2.ToString("F0",CultureInfo.InvariantCulture)+" W/m2";
            return seq;
        }
        public ulong CycleRegionTarget()
        {
            if(!InGlobalRegion) return 0;
            ulong bid=regionRenderer.CycleTargetBuilding();
            notice=regionRenderer.ActiveCityName+" · Target building #"+bid;
            return bid;
        }
        public ulong ApplyRegionIntervention(uint kind,uint durationTicks=60)
        {
            if(!InGlobalRegion) return 0;
            ulong seq=regionRenderer.ApplyIntervention(kind,0,durationTicks);
            var s=regionRenderer.LastSummary;
            notice=regionRenderer.ActiveCityName+" · "+s.TotalResidents+" residents (L1 "+s.L1Count+" / L2 "+s.L2Count+") · Order "+s.OrderScore;
            return seq;
        }
        public string SavePath => Path.Combine(Application.persistentDataPath,"slice-demo.wssave");
        public void SaveSlice()
        {
            if(host==null||saving) return;
            try
            {
                host.SaveBackground(SavePath);
                saving=true;
                notice="Saving slice in background…";
            }
            catch(Exception error)
            {
                notice="Save failed: "+error.Message;
            }
        }
        public void LoadSlice()
        {
            if(saving) {notice="Wait for the save to finish.";return;}
            if(!File.Exists(SavePath)) {notice="No saved world yet.";return;}
            ReplaceFromSave(SavePath,false);
        }
        void ReplaceFromSave(string path,bool imported)
        {
            SliceHost candidate=null;
            try
            {
                // Validate and prepare the replacement before releasing the live world.
                candidate=SliceHost.Load(path);
                var candidateFrame=new SliceFrame();candidate.Fill(candidateFrame,out _);
                var candidatePicker=new SlicePicker(candidate.Geometry,capsuleMesh);
                if(imported)
                {
                    candidate.Save(SavePath);
                    // Remove staging BEFORE syncfs enumerates the filesystem.
                    // Deleting it after sync starts races IDBFS's async reads.
                    File.Delete(path);
                }
                var previous=host;host=candidate;candidate=null;previous?.Dispose();
                ClearInspection();picker=candidatePicker;
                LastFillMs=host.Fill(frame,out var stats);LastAdvance=stats;
                calendar.Apply(frame.Sky);SyncCityBuildingLighting();RefreshStatus();
                notice="Loaded slice (tick "+frame.Tick+")";WorldReplaced?.Invoke();
#if UNITY_WEBGL && !UNITY_EDITOR
                if(imported) {saving=true;browserFlushPending=true;notice="Saving to browser storage…";WorldSimFlushSave(SavePath,gameObject.name);}
#endif
            }
            catch(Exception error) {notice="Load failed: "+error.Message;}
            finally {candidate?.Dispose();}
        }
        // Called by the page toolbar; native HUD and persistence are unchanged.
        public void ExportBrowserSave()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if(saving) {notice="Wait for the save to finish.";return;}
            exportAfterFlush=true;SaveSlice();
            if(!saving) exportAfterFlush=false;
#endif
        }
        public void ImportBrowserSave()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if(saving) {notice="Wait for the save to finish.";return;}
            WorldSimImportSave(SavePath+".import",gameObject.name);
#endif
        }
        public void BrowserImportReady(string path)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if(saving||path!=SavePath+".import") return;
            try {ReplaceFromSave(path,true);} finally {if(File.Exists(path)) File.Delete(path);}
#endif
        }
        public void BrowserSaveComplete(string error)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            saving=false;browserFlushPending=false;
            notice=error.Length==0?"Saved in this browser.":"Browser save failed; download a backup. "+error;
            if(exportAfterFlush)
            {
                exportAfterFlush=false;
                // An export is still available when storage is denied/full.
                WorldSimDownloadSave(SavePath);
            }
#endif
        }
        public void BrowserImportError(string error)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            notice="Import failed: "+error;
#endif
        }
        void RefreshStatus()
        {
            string process=PlatformStats.FootprintBytes==0?"n/a":(PlatformStats.FootprintBytes/1048576.0).ToString("F0",CultureInfo.InvariantCulture)+"MB";
            status=FormattableString.Invariant($"REAL BLOCK · seed{Seed} · {frame.Population} people ·58 footprints\n{fps:F0} fps · frame {meanFrame:F2}ms (max{maxFrame:F2}) · fill {meanFill:F3}ms\nNative apply/tick {meanApply:F4}ms (max call{maxApply:F3}) · tick{frame.Tick}\nL1 {frame.L1} · L2 {frame.L2} · local {frame.LocalStationary} · transit {frame.InTransit} · off-map {frame.OffMapStationary}\nMemory: managed {GC.GetTotalMemory(false)/1048576.0:F0}MB · process {process} · thermal {PlatformStats.ThermalName(PlatformStats.ThermalState)}");
        }
        void WriteCsv(double now)
        {
            var c=CultureInfo.InvariantCulture;
            log.WriteLine(string.Join(",",(now-runStart).ToString("F3",c),"real-slice",Seed,frame.Population,Geometry.Buildings.Length,Geometry.Vertices.Length,Geometry.Indices.Length,frame.Tick,frame.Scale,
                fps.ToString("F3",c),meanFrame.ToString("F3",c),maxFrame.ToString("F3",c),meanFill.ToString("F4",c),meanApply.ToString("F5",c),maxApply.ToString("F4",c),frame.L1,frame.L2,frame.LocalStationary,frame.InTransit,frame.OffMapStationary,
                (GC.GetTotalMemory(false)/1048576.0).ToString("F2",c),(Profiler.GetTotalAllocatedMemoryLong()/1048576.0).ToString("F2",c),PlatformStats.FootprintBytes==0?"":(PlatformStats.FootprintBytes/1048576.0).ToString("F2",c),PlatformStats.ThermalState));log.Flush();
        }
        /// <summary>Logical HUD units per pixel; the camera viewport excludes the top strip of HudStripHeight units.</summary>
        public static float HudUnits=>HudScale();
        public const float HudStripHeight=266;
        void OnDisable() {Release();}
        void OnDestroy() {Release();}
        void Release()
        {
            ClearInspection();tap.Cancel();pointerUiCapture=false;picker=null;InspectionQueries=0;planetAngleEasing=false;
            if(earthBackdrop!=null) earthBackdrop.CityViewChanged-=OnCityViewChanged;
            solarSystem?.Dispose();solarSystem=null;
            cosmicView?.Dispose();cosmicView=null;
            planetGlobe?.Dispose();planetGlobe=null;
            regionRenderer?.Dispose();regionRenderer=null;
            host?.Dispose();host=null;log?.Dispose();log=null;
            calendar?.Dispose();calendar=null;
            if(staticRoot!=null) DestroyImmediate(staticRoot);if(groundRoot!=null) DestroyImmediate(groundRoot);staticRoot=groundRoot=null;
            foreach(var mesh in new[]{staticMesh,groundMesh,capsuleMesh,barMesh,globeMesh,orbitRingMesh,saturnRingMesh}) if(mesh!=null) DestroyImmediate(mesh);staticMesh=groundMesh=capsuleMesh=barMesh=globeMesh=orbitRingMesh=saturnRingMesh=null;
            if(staticMaterials!=null) foreach(var material in staticMaterials) if(material!=null) DestroyImmediate(material);staticMaterials=null;
            if(regionBuildingMaterials!=null) foreach(var material in regionBuildingMaterials) if(material!=null) DestroyImmediate(material);regionBuildingMaterials=null;
            if(solarBodyMaterials!=null) foreach(var material in solarBodyMaterials) if(material!=null) DestroyImmediate(material);solarBodyMaterials=null;
            if(groundMaterial!=null) DestroyImmediate(groundMaterial);if(residentMaterial!=null) DestroyImmediate(residentMaterial);if(aggregateMaterial!=null) DestroyImmediate(aggregateMaterial);if(regionBuildingMaterial!=null) DestroyImmediate(regionBuildingMaterial);if(regionGroundMaterial!=null) DestroyImmediate(regionGroundMaterial);if(globeMaterial!=null) DestroyImmediate(globeMaterial);
            if(starMaterial!=null) DestroyImmediate(starMaterial);if(orbitMaterial!=null) DestroyImmediate(orbitMaterial);if(saturnRingMaterial!=null) DestroyImmediate(saturnRingMaterial);
            if(planetPlayableMaterial!=null) DestroyImmediate(planetPlayableMaterial);if(planetNormalMaterial!=null) DestroyImmediate(planetNormalMaterial);if(planetCrisisMaterial!=null) DestroyImmediate(planetCrisisMaterial);if(planetCorridorMaterial!=null) DestroyImmediate(planetCorridorMaterial);if(selectionHighlightMaterial!=null) DestroyImmediate(selectionHighlightMaterial);
            if(sidewalkMaterial!=null) DestroyImmediate(sidewalkMaterial);if(roadMaterial!=null) DestroyImmediate(roadMaterial);if(roadMarkingMaterial!=null) DestroyImmediate(roadMarkingMaterial);if(rooftopMaterial!=null) DestroyImmediate(rooftopMaterial);if(vehicleBodyMaterial!=null) DestroyImmediate(vehicleBodyMaterial);if(vehicleCabMaterial!=null) DestroyImmediate(vehicleCabMaterial);if(treeTrunkMaterial!=null) DestroyImmediate(treeTrunkMaterial);if(treeCanopyMaterial!=null) DestroyImmediate(treeCanopyMaterial);if(atmosphereMaterial!=null) DestroyImmediate(atmosphereMaterial);if(sunHaloMaterial!=null) DestroyImmediate(sunHaloMaterial);if(landmarkMaterial!=null) DestroyImmediate(landmarkMaterial);if(weatherMaterial!=null) DestroyImmediate(weatherMaterial);if(lampPostMaterial!=null) DestroyImmediate(lampPostMaterial);if(lampBulbMaterial!=null) DestroyImmediate(lampBulbMaterial);if(parkLawnMaterial!=null) DestroyImmediate(parkLawnMaterial);if(planetCloudMaterial!=null) DestroyImmediate(planetCloudMaterial);if(planetHazardMaterial!=null) DestroyImmediate(planetHazardMaterial);if(galaxyCoreMaterial!=null) DestroyImmediate(galaxyCoreMaterial);if(galaxyArmMaterial!=null) DestroyImmediate(galaxyArmMaterial);if(cosmicWebNodeMaterial!=null) DestroyImmediate(cosmicWebNodeMaterial);if(cosmicWebFilamentMaterial!=null) DestroyImmediate(cosmicWebFilamentMaterial);if(skylineMaterial!=null) DestroyImmediate(skylineMaterial);if(virusCapsidMaterial!=null) DestroyImmediate(virusCapsidMaterial);if(hostCellMaterial!=null) DestroyImmediate(hostCellMaterial);
            groundMaterial=residentMaterial=aggregateMaterial=regionBuildingMaterial=regionGroundMaterial=globeMaterial=starMaterial=orbitMaterial=saturnRingMaterial=planetPlayableMaterial=planetNormalMaterial=planetCrisisMaterial=planetCorridorMaterial=selectionHighlightMaterial=sidewalkMaterial=roadMaterial=roadMarkingMaterial=rooftopMaterial=vehicleBodyMaterial=vehicleCabMaterial=treeTrunkMaterial=treeCanopyMaterial=atmosphereMaterial=sunHaloMaterial=landmarkMaterial=weatherMaterial=lampPostMaterial=lampBulbMaterial=parkLawnMaterial=planetCloudMaterial=planetHazardMaterial=galaxyCoreMaterial=galaxyArmMaterial=cosmicWebNodeMaterial=cosmicWebFilamentMaterial=skylineMaterial=virusCapsidMaterial=hostCellMaterial=null;
            DestroyRuntimeTexture(ref facadeTexture);DestroyRuntimeTexture(ref commercialFacadeTexture);
            DestroyRuntimeTexture(ref groundTexture);DestroyRuntimeTexture(ref earthTexture);
            DestroyRuntimeTexture(ref jupiterTexture);DestroyRuntimeTexture(ref marsTexture);
            DestroyRuntimeTexture(ref moonTexture);DestroyRuntimeTexture(ref venusTexture);
            DestroyRuntimeTexture(ref saturnTexture);DestroyRuntimeTexture(ref neptuneTexture);
        }
        static void DestroyRuntimeTexture(ref Texture2D tex)
        {
            if(tex!=null&&(tex.name.StartsWith("Procedural")||tex.name.StartsWith("BayRidge"))) DestroyImmediate(tex);
            tex=null;
        }
    }
}
