using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using WorldSim.Bridge;
using WorldSim.Rendering;

namespace WorldSim.UI
{
    /// <summary>
    /// Visible reactions (GP-003): an effect where each power lands, a status icon above every
    /// affected resident, a camera ease to the target on cast and an optional follow mode.
    /// Presentation only: reads the frame and the HUD's polled consequence rows, never writes
    /// simulation state. Warmed drawing reuses fixed matrix arrays and allocates nothing.
    /// </summary>
    [RequireComponent(typeof(SliceDemo),typeof(GameHud))]
    public sealed class Reactions : MonoBehaviour
    {
        struct Effect {public EffectKind Kind;public Vector3 At;public double Start;}
        const int MaxEffects=16,Sparks=6,RainStreaks=120,Icons=6,ClusterColumns=4;
        const float HeadClearance=2.3f,RoofClearance=1.4f,ClusterSpacing=0.9f,ResidentZoom=60,BuildingZoom=90;
        static readonly Color[] IconColours=
        {
            Color.clear,new Color(0.55f,0.95f,0.55f),new Color(0.35f,0.65f,1),new Color(1,0.8f,0.25f),new Color(0.62f,0.7f,0.85f),new Color(0.95f,0.18f,0.18f)
        };
        SliceDemo demo;GameHud hud;
        readonly ResidentStatus status=new ResidentStatus();
        readonly Effect[] effects=new Effect[MaxEffects];int effectCount;
        Mesh box,ring;
        readonly Material[] iconMaterials=new Material[Icons];
        Material blessMaterial,curseMaterial,inspireMaterial,dreadMaterial,ringMaterial,cloudMaterial,rainMaterial,devotedHaloMaterial,fearfulHaloMaterial;
        readonly Matrix4x4[][] iconMatrices=new Matrix4x4[Icons][];
        readonly int[] iconCounts=new int[Icons];
        readonly Matrix4x4[] blessMatrices=new Matrix4x4[MaxEffects*(Sparks+1)],curseMatrices=new Matrix4x4[MaxEffects*(Sparks+1)],inspireMatrices=new Matrix4x4[MaxEffects*(Sparks+1)],dreadMatrices=new Matrix4x4[MaxEffects*(Sparks+1)],ringMatrices=new Matrix4x4[MaxEffects];
        readonly Matrix4x4[] devotedMatrices=new Matrix4x4[SliceFrame.MaxPopulation],fearfulMatrices=new Matrix4x4[SliceFrame.MaxPopulation];
        readonly ulong[] buildingIds=new ulong[SliceFrame.BuildingCount];
        readonly Vector3[] buildingRoofs=new Vector3[SliceFrame.BuildingCount];
        readonly long[] buildingFaithSum=new long[SliceFrame.BuildingCount];
        readonly int[] buildingFaithCount=new int[SliceFrame.BuildingCount];
        readonly Matrix4x4[] devotedBuildingMatrices=new Matrix4x4[SliceFrame.BuildingCount],fearfulBuildingMatrices=new Matrix4x4[SliceFrame.BuildingCount];
        int buildingIndexCount;
        readonly Matrix4x4[] cloudMatrices=new Matrix4x4[3],rainMatrices=new Matrix4x4[RainStreaks];
        readonly Vector3[] rainSpots=new Vector3[RainStreaks];
        readonly Dictionary<ulong,SliceBuilding> buildings=new Dictionary<ulong,SliceBuilding>();
        readonly Dictionary<ulong,int> clusterSlots=new Dictionary<ulong,int>();
        SliceGeometry indexed;
        Bounds drawBounds;
        ulong following;
        // The camera revision after this component's last write; any other change is a takeover.
        uint owned;
        /// <summary>Statuses shown now, for tests.</summary>
        public ResidentStatus Status=>status;
        /// <summary>The resident the camera follows, or 0.</summary>
        public ulong Following=>following;
        public int ActiveEffects=>effectCount;
        /// <summary>Icons submitted by the last draw, for tests.</summary>
        public int DrawnIcons {get;private set;}
        public int DrawnHalos {get;private set;}
        public int DrawnBuildingAuras {get;private set;}
        public bool StormVisible {get;private set;}

        static Material Lit(string name,Color colour)
        {
            Shader shader=Shader.Find("Universal Render Pipeline/Lit");
            if(shader==null) throw new System.InvalidOperationException("Missing URP Lit shader.");
            return new Material(shader) {name=name,color=colour,enableInstancing=true};
        }
        void OnEnable()
        {
            demo=GetComponent<SliceDemo>();hud=GetComponent<GameHud>();
            box=ToyMeshes.Box();ring=ToyMeshes.Ring();
            for(int i=1;i<Icons;i++) {iconMaterials[i]=Lit("Status icon "+(StatusIcon)i,IconColours[i]);iconMatrices[i]=new Matrix4x4[SliceFrame.MaxPopulation];}
            blessMaterial=Lit("Bless glow",new Color(1,0.85f,0.35f));curseMaterial=Lit("Curse puff",new Color(0.35f,0.8f,0.25f));
            inspireMaterial=Lit("Inspire spark",new Color(0.45f,0.92f,1f));dreadMaterial=Lit("Dread pulse",new Color(0.75f,0.12f,0.22f));
            ringMaterial=Lit("Gathering ring",new Color(1,0.75f,0.3f));cloudMaterial=Lit("Storm cloud",new Color(0.22f,0.24f,0.28f));rainMaterial=Lit("Rain",new Color(0.55f,0.7f,0.95f));
            devotedHaloMaterial=Lit("Devoted halo",new Color(1f,0.82f,0.22f));fearfulHaloMaterial=Lit("Fearful halo",new Color(0.82f,0.16f,0.22f));
            if(hud!=null) {hud.ConsequenceSeen+=OnConsequence;hud.Casted+=OnCasted;}
            demo.WorldReplaced+=OnWorldReplaced;
        }
        void OnDisable()
        {
            if(hud!=null) {hud.ConsequenceSeen-=OnConsequence;hud.Casted-=OnCasted;}
            if(demo!=null) demo.WorldReplaced-=OnWorldReplaced;
            if(box!=null) Destroy(box);if(ring!=null) Destroy(ring);box=ring=null;
            for(int i=1;i<Icons;i++) if(iconMaterials[i]!=null) Destroy(iconMaterials[i]);
            foreach(var m in new[]{blessMaterial,curseMaterial,inspireMaterial,dreadMaterial,ringMaterial,cloudMaterial,rainMaterial,devotedHaloMaterial,fearfulHaloMaterial}) if(m!=null) Destroy(m);
            blessMaterial=curseMaterial=inspireMaterial=dreadMaterial=ringMaterial=cloudMaterial=rainMaterial=devotedHaloMaterial=fearfulHaloMaterial=null;
            status.Clear();effectCount=0;following=0;indexed=null;buildings.Clear();buildingIndexCount=0;DrawnBuildingAuras=0;
        }
        void OnConsequence(InspectionEvent e,SliceConsequences c)
        {
            status.Apply(e,c.RootTag,c.End);
            if(e.Tag==24)
            {
                Index();
                if(indexed!=null&&Locate(e.A,out var where)) AddEffect(e.C!=0?EffectKind.Inspire:EffectKind.Dread,where,Time.realtimeSinceStartupAsDouble);
            }
            else if(c.RootTag==14&&e.Tag==15&&e.A!=c.Subject)
            {
                Index();
                if(indexed!=null&&Locate(e.A,out var rippleWhere)) AddEffect(EffectKind.Bless,rippleWhere,Time.realtimeSinceStartupAsDouble);
            }
        }
        void OnWorldReplaced() {status.Clear();effectCount=0;following=0;demo.Orbit?.CancelEase();}
        void OnCasted(ushort tag,ulong subject)
        {
            Index();if(indexed==null) return;
            double now=Time.realtimeSinceStartupAsDouble;var orbit=demo.Orbit;
            if(tag==HudCasts.StormTag) {status.BeginStorm(demo.CurrentFrame.SimTimeMicroseconds+(long)GameHud.StormUs);return;}
            if(tag==HudCasts.GatherTag)
            {
                if(!buildings.TryGetValue(subject,out var home)) return;
                // On the roof: an opaque ring at ground level would spend its life inside the walls.
                var at=new Vector3(home.Centroid.x,home.Height+0.1f,home.Centroid.y);
                AddEffect(EffectKind.Gathering,at,now);Ease(new Vector3(at.x,0.85f,at.z),BuildingZoom,now);
                return;
            }
            if(!Locate(subject,out var where)) return;
            if(tag==HudCasts.WhisperTag) {Ease(new Vector3(where.x,0.85f,where.z),ResidentZoom,now);return;}
            AddEffect(tag==HudCasts.BlessTag?EffectKind.Bless:EffectKind.Curse,where,now);
            Ease(new Vector3(where.x,0.85f,where.z),ResidentZoom,now);
        }
        /// <summary>Follow a resident (0 stops). Following eases there first, then tracks every frame.</summary>
        public void Follow(ulong id)
        {
            // Own the current pose even when there is nowhere to ease to, so following is not read as a takeover.
            following=id;if(demo.Orbit!=null) owned=demo.Orbit.Revision;
            if(id==0||!Locate(id,out var where)) return;
            Ease(new Vector3(where.x,0.85f,where.z),ResidentZoom,Time.realtimeSinceStartupAsDouble);
        }
        void Ease(Vector3 target,float zoom,double now)
        {
            var orbit=demo.Orbit;if(orbit==null) return;
            orbit.EaseTo(target,Mathf.Min(orbit.Distance,zoom),now);owned=orbit.Revision;
        }
        void AddEffect(EffectKind kind,Vector3 at,double now)
        {
            // Oldest first: a full list drops the effect closest to finishing.
            if(effectCount==MaxEffects) {System.Array.Copy(effects,1,effects,0,MaxEffects-1);effectCount--;}
            effects[effectCount++]=new Effect {Kind=kind,At=at,Start=now};
        }
        void Index()
        {
            var geometry=demo.Geometry;if(geometry==null||ReferenceEquals(geometry,indexed)) return;
            indexed=geometry;buildings.Clear();buildingIndexCount=0;
            foreach(var row in geometry.Buildings) if(row.Featured)
            {
                buildings[row.Id]=row;
                if(buildingIndexCount<SliceFrame.BuildingCount)
                {
                    buildingIds[buildingIndexCount]=row.Id;
                    buildingRoofs[buildingIndexCount]=new Vector3(row.Centroid.x,row.Height+0.18f,row.Centroid.y);
                    buildingIndexCount++;
                }
            }
            drawBounds=geometry.Bounds;drawBounds.Expand(60);
            var b=geometry.Bounds;uint h=2166136261;
            for(int i=0;i<RainStreaks;i++)
            {
                // Fixed per-streak spots and phases from an integer hash: steady, repeatable rain.
                h=(h^(uint)i)*16777619;float u=(h&1023)/1023f;h=(h^0x9e37u)*16777619;float v=(h&1023)/1023f;h=(h^0x7f4au)*16777619;
                rainSpots[i]=new Vector3(Mathf.Lerp(b.min.x,b.max.x,u),(h&1023)/1024f,Mathf.Lerp(b.min.z,b.max.z,v));
            }
        }
        Vector3 Roof(ulong building,int slot)
        {
            if(!buildings.TryGetValue(building,out var row)) return new Vector3(float.NaN,0,0);
            float x=(slot%ClusterColumns-(ClusterColumns-1)*0.5f)*ClusterSpacing,z=(slot/ClusterColumns)*ClusterSpacing;
            return new Vector3(row.Centroid.x+x,row.Height+RoofClearance,row.Centroid.y+z);
        }
        /// <summary>A resident's current point: their feet when drawn locally, otherwise their home's roof.</summary>
        bool Locate(ulong id,out Vector3 where)
        {
            var frame=demo.CurrentFrame;where=default;
            for(int i=0;i<frame.Population;i++)
            {
                var r=frame.Residents[i];if(r.Id!=id) continue;
                if(r.Location==1) {where=r.Foot;return true;}
                where=Roof(r.Governing,0);return !float.IsNaN(where.x);
            }
            return false;
        }
        void LateUpdate()
        {
            if(demo==null||demo.Geometry==null||box==null) return;
            Index();double now=Time.realtimeSinceStartupAsDouble;var orbit=demo.Orbit;
            if(following!=0&&(orbit==null||demo.CurrentInspection==null||demo.CurrentInspection.Id!=following)) following=0;
            if(orbit!=null&&(orbit.Easing||following!=0))
            {
                // Player input, Overview, Street or a resize moved the camera since our last write: hand it back.
                if(orbit.Revision!=owned) {orbit.CancelEase();following=0;}
                else
                {
                    Vector3 where=default;bool here=following!=0&&Locate(following,out where);
                    if(orbit.Easing) {if(here) orbit.RetargetEase(new Vector3(where.x,0.85f,where.z));orbit.StepEase(now,ReactionMath.Ease,ReactionMath.EaseSeconds);}
                    else if(here) orbit.Track(where);
                    owned=orbit.Revision;
                }
            }
            Draw(now);
        }
        /// <summary>True at the Bay Ridge block or street scale, the only scales Reactions draws at.</summary>
        public static bool AtBlockScale(SliceDemo d)=>d!=null&&!d.InGlobalRegion&&!d.InPlanetGlobe&&!d.InSolarSystem&&!d.InCosmicScale;
        /// <summary>Submit icons and effects for this frame. Public so tests can check warm allocation.</summary>
        public void Draw(double now)
        {
            if(box==null||indexed==null) return;
            // Reactions belong to the Bay Ridge block and its street view. A global city, the globe and space draw
            // their own action visuals (RegionEffects, GlobeEffects, CosmicScaleView; ADR 0043), so nothing from the
            // block may leak into them at its old coordinates.
            if(!AtBlockScale(demo)) {DrawnIcons=DrawnHalos=DrawnBuildingAuras=0;StormVisible=false;return;}
            var frame=demo.CurrentFrame;long sim=frame.SimTimeMicroseconds;
            for(int i=1;i<Icons;i++) iconCounts[i]=0;
            clusterSlots.Clear();float bob=ReactionMath.Bob(now);
            var spin=Quaternion.Euler(45,(float)(now*90%360),45);var size=Vector3.one*0.45f;
            for(int i=0;i<frame.Population;i++)
            {
                var r=frame.Residents[i];var icon=status.Get(r.Id,sim,out ulong building);if(icon==StatusIcon.None) continue;
                Vector3 at;
                if(r.Location==1) at=r.Foot+Vector3.up*HeadClearance;
                else
                {
                    ulong place=building!=0?building:r.Governing;
                    clusterSlots.TryGetValue(place,out int slot);clusterSlots[place]=slot+1;
                    at=Roof(place,slot);if(float.IsNaN(at.x)) continue;
                }
                at.y+=bob;int k=(int)icon;iconMatrices[k][iconCounts[k]++]=Matrix4x4.TRS(at,spin,size);
            }
            int drawn=0;
            for(int k=1;k<Icons;k++) {drawn+=iconCounts[k];Submit(iconMaterials[k],box,iconMatrices[k],iconCounts[k]);}
            DrawnIcons=drawn;
            int devotedCount=0,fearfulCount=0,devotedBuildings=0,fearfulBuildings=0;
            var god=hud!=null?hud.CurrentGod:null;
            if(god!=null)
            {
                for(int k=0;k<buildingIndexCount;k++) {buildingFaithSum[k]=0;buildingFaithCount[k]=0;}
                var haloScale=new Vector3(0.95f,0.25f,0.95f);
                for(int i=0;i<frame.Population;i++)
                {
                    var r=frame.Residents[i];
                    int f=god.FaithOf(r.Id);
                    for(int k=0;k<buildingIndexCount;k++) if(buildingIds[k]==r.Governing) {buildingFaithSum[k]+=f;buildingFaithCount[k]++;break;}
                    if(r.Location!=1) continue;
                    if(f>=40) devotedMatrices[devotedCount++]=Matrix4x4.TRS(r.Foot+Vector3.up*0.06f,Quaternion.identity,haloScale);
                    else if(f<=-40) fearfulMatrices[fearfulCount++]=Matrix4x4.TRS(r.Foot+Vector3.up*0.06f,Quaternion.identity,haloScale);
                }
                float pulse=1f+0.08f*Mathf.Sin((float)(now*3.0));
                var auraScale=new Vector3(3.2f*pulse,0.25f,3.2f*pulse);
                for(int k=0;k<buildingIndexCount;k++)
                {
                    if(buildingFaithCount[k]<=0) continue;
                    int mean=(int)(buildingFaithSum[k]/buildingFaithCount[k]);
                    if(mean>=25) devotedBuildingMatrices[devotedBuildings++]=Matrix4x4.TRS(buildingRoofs[k],Quaternion.identity,auraScale);
                    else if(mean<=-25) fearfulBuildingMatrices[fearfulBuildings++]=Matrix4x4.TRS(buildingRoofs[k],Quaternion.identity,auraScale);
                }
            }
            Submit(devotedHaloMaterial,ring,devotedMatrices,devotedCount);
            Submit(fearfulHaloMaterial,ring,fearfulMatrices,fearfulCount);
            Submit(devotedHaloMaterial,ring,devotedBuildingMatrices,devotedBuildings);
            Submit(fearfulHaloMaterial,ring,fearfulBuildingMatrices,fearfulBuildings);
            DrawnHalos=devotedCount+fearfulCount;
            DrawnBuildingAuras=devotedBuildings+fearfulBuildings;
            int live=0,bless=0,curse=0,inspire=0,dread=0,rings=0;
            for(int i=0;i<effectCount;i++)
            {
                var e=effects[i];double age=now-e.Start;if(!ReactionMath.Alive(e.Kind,age)) continue;
                effects[live++]=e;float s=ReactionMath.Size(e.Kind,age);
                if(e.Kind==EffectKind.Gathering)
                {
                    float radius=ReactionMath.RingRadius(age);
                    ringMatrices[rings++]=Matrix4x4.TRS(e.At,Quaternion.identity,new Vector3(radius,1,radius));
                    continue;
                }
                if(e.Kind==EffectKind.Bless)
                {
                    // A rising gold column with sparks spiralling up around it.
                    blessMatrices[bless++]=Matrix4x4.TRS(e.At+Vector3.up*(1.6f*s),Quaternion.identity,new Vector3(0.9f*s,1.6f*s,0.9f*s));
                    for(int j=0;j<Sparks;j++)
                    {
                        float angle=(j*60+(float)age*180)*Mathf.Deg2Rad;
                        blessMatrices[bless++]=Matrix4x4.TRS(e.At+new Vector3(Mathf.Cos(angle)*0.8f,0.3f+(float)age*2,Mathf.Sin(angle)*0.8f),Quaternion.identity,Vector3.one*0.18f);
                    }
                }
                else if(e.Kind==EffectKind.Inspire)
                {
                    // A luminous cyan spire with rising sparks.
                    inspireMatrices[inspire++]=Matrix4x4.TRS(e.At+Vector3.up*(1.5f*s),Quaternion.identity,new Vector3(0.65f*s,1.5f*s,0.65f*s));
                    for(int j=0;j<Sparks;j++)
                    {
                        float angle=(j*60+(float)age*220)*Mathf.Deg2Rad;
                        inspireMatrices[inspire++]=Matrix4x4.TRS(e.At+new Vector3(Mathf.Cos(angle)*0.65f,0.5f+(float)age*1.8f,Mathf.Sin(angle)*0.65f),Quaternion.identity,Vector3.one*0.15f);
                    }
                }
                else if(e.Kind==EffectKind.Dread)
                {
                    // A pulsing crimson core with tightening shards.
                    dreadMatrices[dread++]=Matrix4x4.TRS(e.At+Vector3.up*1.1f,Quaternion.Euler(0,(float)(age*-150),0),Vector3.one*(1.2f*s));
                    for(int j=0;j<Sparks;j++)
                    {
                        float angle=j*60*Mathf.Deg2Rad,reach=Mathf.Max(0.25f,1.4f-(float)age*0.9f);
                        dreadMatrices[dread++]=Matrix4x4.TRS(e.At+new Vector3(Mathf.Cos(angle)*reach,1.1f,Mathf.Sin(angle)*reach),Quaternion.identity,Vector3.one*(0.22f*Mathf.Max(0.2f,s)));
                    }
                }
                else
                {
                    // A green puff that swells and shrinks, shedding bits outward.
                    curseMatrices[curse++]=Matrix4x4.TRS(e.At+Vector3.up*1.2f,Quaternion.Euler(0,(float)(age*120),0),Vector3.one*(1.4f*s));
                    for(int j=0;j<Sparks;j++)
                    {
                        float angle=j*60*Mathf.Deg2Rad,reach=0.5f+(float)age*1.5f;
                        curseMatrices[curse++]=Matrix4x4.TRS(e.At+new Vector3(Mathf.Cos(angle)*reach,1.2f,Mathf.Sin(angle)*reach),Quaternion.identity,Vector3.one*(0.3f*Mathf.Max(0.2f,s)));
                    }
                }
            }
            effectCount=live;
            Submit(blessMaterial,box,blessMatrices,bless);Submit(curseMaterial,box,curseMatrices,curse);Submit(inspireMaterial,box,inspireMatrices,inspire);Submit(dreadMaterial,box,dreadMatrices,dread);Submit(ringMaterial,ring,ringMatrices,rings);
            StormVisible=status.StormActive(sim);
            if(StormVisible)
            {
                var b=indexed.Bounds;float ground=b.min.y,top=b.max.y+8;
                for(int i=0;i<3;i++)
                {
                    float shift=(i-1)*b.size.x*0.22f;
                    cloudMatrices[i]=Matrix4x4.TRS(new Vector3(b.center.x+shift,top+1.5f+(i%2)*1.2f,b.center.z+(i-1)*b.size.z*0.1f),Quaternion.identity,new Vector3(b.size.x*0.45f,2.5f,b.size.z*0.6f));
                }
                Submit(cloudMaterial,box,cloudMatrices,3);
                for(int i=0;i<RainStreaks;i++)
                {
                    var spot=rainSpots[i];float y=ground+ReactionMath.RainY(now,spot.y)/ReactionMath.RainHeight*(top-ground);
                    rainMatrices[i]=Matrix4x4.TRS(new Vector3(spot.x,y,spot.z),Quaternion.identity,new Vector3(0.05f,1.1f,0.05f));
                }
                Submit(rainMaterial,box,rainMatrices,RainStreaks);
            }
        }
        void Submit(Material material,Mesh mesh,Matrix4x4[] matrices,int count)
        {
            if(count==0) return;
            var parameters=new RenderParams(material) {worldBounds=drawBounds,shadowCastingMode=ShadowCastingMode.Off,receiveShadows=false};
            Graphics.RenderMeshInstanced(parameters,mesh,0,matrices,count);
        }
    }
}
