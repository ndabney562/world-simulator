using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using WorldSim.Bridge;
using WorldSim.Rendering;

namespace WorldSim.UI
{
    /// <summary>
    /// UI Toolkit floating god-game HUD: time controls, faith &amp; goals, resident/building card,
    /// story feed, and power dock. Presentation only: every action goes through SliceDemo.
    /// </summary>
    [RequireComponent(typeof(SliceDemo))]
    public sealed class GameHud : MonoBehaviour
    {
        enum Power {None,Curse,Bless,Inspire,Dread,Gather}
        public const ulong StormUs=3600000000,GatherUs=1800000000;
        const int FeedLines=8;
        const double PollSeconds=1;
        const int GoalRows=4,WorldLabelPool=12;
        static readonly Color Panel=new Color(0.06f,0.08f,0.12f,0.84f),Border=new Color(1f,1f,1f,0.14f),Accent=new Color(0.95f,0.72f,0.28f),Text=new Color(0.93f,0.93f,0.91f),Dim=new Color(0.65f,0.68f,0.73f),PlayableCyan=new Color(0.38f,0.92f,0.98f);
        static readonly Color IdleButton=new Color(0.16f,0.19f,0.25f,0.92f),ActiveSpeed=new Color(0.55f,0.40f,0.12f,0.96f),ArmedButton=new Color(0.58f,0.14f,0.22f,0.96f),NegativeFaith=new Color(0.85f,0.28f,0.28f);
        SliceDemo demo;
        UIDocument document;
        PanelSettings settings;
        ThemeStyleSheet theme;
        VisualElement root,card,controls,faithPanel,faithFill,feedPanel,powerBar,schedule,cityRow,milestoneToast,eraOverlay,settingsDrawer,newsBar,scaleDock,scaleFadeOverlay;
        Label calendar,notice,stats,cardTitle,cardBody,cardFaith,faithMeter,faithUnlocks,faithSentiment,feedEmpty,hint,scaleLabel,scaleBenchmark,milestoneLabel,eraTitle,eraBody,crisisAlert,newsHeadline;
        Slider scaleSlider;
        readonly Label[] goalLabels=new Label[GoalRows];
        readonly Label[] worldLabels=new Label[WorldLabelPool];
        readonly Vector2[] placedLabels=new Vector2[WorldLabelPool];
        Button curse,bless,inspire,dread,storm,gather,closeCard,follow,statsToggle,muteToggle,earthToggle,regionTarget,enterCity,scenarioBtn,scaleBlockBtn,scaleGlobeBtn,scaleSolarBtn,menuToggle,logToggle;
        Button[] powerButtons,scaleTickButtons;
        readonly Dictionary<uint,Button> speeds=new Dictionary<uint,Button>();
        Reactions reactions;
        GodAudio audioCues;
        readonly List<HudWatch> watches=new List<HudWatch>();
        readonly HashSet<ulong> seen=new HashSet<ulong>();
        readonly Dictionary<ulong,string> names=new Dictionary<ulong,string>();
        readonly List<string> feed=new List<string>();
        readonly List<Label> feedLabels=new List<Label>();
        SliceInspection shown;
        Power armed;bool built,statsVisible,menuOpen,feedVisible,eraDismissed,eraRequested,syncingSlider;
        double nextPoll,warningUntil,milestoneUntil,noticeHeadlineUntil;
        string warning="",lastNewsText="",lastDemoNotice="",lastScaleReadout="",lastScalePlace="";
        int lastOrderTier,lastEraTier,lastScaleIdx=-2,lastQuantizedLog=-1,lastBenchmarkBand=-1;
        WorldScenario lastShownScenario=(WorldScenario)(-1);
        // Faith and goals: polled at most once a real second; strings are built on the poll only.
        SliceGod god;double nextGod;bool godWarned;
        readonly GoalWatch goalWatch=new GoalWatch();
        readonly List<SliceGoal> completedGoals=new List<SliceGoal>();
        public string MeterText=>faithMeter!=null?faithMeter.text:"";
        public string SentimentText=>faithSentiment!=null?faithSentiment.text:"";
        public SliceGod CurrentGod=>god;
        public string CardFaithText=>cardFaith!=null&&cardFaith.resolvedStyle.display!=DisplayStyle.None?cardFaith.text:"";
        public bool PowerArmed=>armed!=Power.None;
        public IReadOnlyList<string> Feed=>feed;
        /// <summary>Each consequence row the first time a poll sees it, with its group.</summary>
        public event System.Action<InspectionEvent,SliceConsequences> ConsequenceSeen;
        /// <summary>A power that applied: its root tag and subject (0 for a storm).</summary>
        public event System.Action<ushort,ulong> Casted;
        /// <summary>A daily goal completed between two polls.</summary>
        public event System.Action<SliceGoal> GoalCompleted;
        public bool IsMuted=>audioCues!=null&&audioCues.Muted;
        public void ToggleMute() {if(audioCues!=null) audioCues.Muted=!audioCues.Muted;}
        /// <summary>Select or deselect the power; the next resident tap casts it.</summary>
        public void TogglePower() {if(demo!=null&&demo.InSolarSystem) {demo.ApplySolarIntervention(2,42000);return;} if(demo!=null&&demo.InPlanetGlobe) {demo.ApplyPlanetIntervention(2,30);return;} if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(2,60);return;} Toggle(Power.Curse);}
        /// <summary>Select or deselect bless; the next resident tap casts it.</summary>
        public void ToggleBless() {if(demo!=null&&demo.InSolarSystem) {demo.ApplySolarIntervention(4,0);return;} if(demo!=null&&demo.InPlanetGlobe) {demo.ApplyPlanetIntervention(3,0);return;} if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(3,0);return;} Toggle(Power.Bless);}
        /// <summary>Select or deselect Inspire whisper; the next resident tap casts it.</summary>
        public void ToggleInspire() {if(demo!=null&&demo.InSolarSystem) {demo.ApplySolarIntervention(3,-2000);return;} if(demo!=null&&demo.InPlanetGlobe) {demo.ApplyPlanetIntervention(5,0);return;} if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(5,0);return;} Toggle(Power.Inspire);}
        /// <summary>Select or deselect Dread whisper; the next resident tap casts it.</summary>
        public void ToggleDread() {if(demo!=null&&demo.InSolarSystem) {demo.ApplySolarIntervention(3,2000);return;} if(demo!=null&&demo.InPlanetGlobe) {demo.ApplyPlanetIntervention(PlanetStatusRules.ApplyDisaster,(int)PlanetStatusRules.DisasterKindAuto);return;} if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(6,0);return;} Toggle(Power.Dread);}
        /// <summary>Select or deselect gathering; the next featured-building tap casts it.</summary>
        public void ToggleGather() {if(demo!=null&&demo.InSolarSystem) {demo.WarpSolarDays(30);return;} if(demo!=null&&demo.InPlanetGlobe) {demo.WarpPlanetDays(30);return;} if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(4,60);return;} Toggle(Power.Gather);}
        void Toggle(Power p) {armed=armed==p?Power.None:p;}
        void ToggleStats() {statsVisible=!statsVisible;}
        void ToggleEarth() {demo.EarthBackdrop?.ToggleBackdrop();}
        /// <summary>Storm needs no target: it casts at once for one hour.</summary>
        public void CastStorm()
        {
            if(demo!=null&&demo.InSolarSystem) {demo.ApplySolarIntervention(1,6);armed=Power.None;return;}
            if(demo!=null&&demo.InPlanetGlobe) {demo.ApplyPlanetIntervention(1,350);armed=Power.None;return;}
            if(demo!=null&&demo.InGlobalRegion) {demo.ApplyRegionIntervention(1,60);armed=Power.None;return;}
            // A failed cast leaves any armed power armed.
            if(Cast(HudCasts.StormTag,0,()=>demo.Storm(StormUs))) armed=Power.None;
        }
        /// <summary>Watches the HUD is polling, for tests.</summary>
        public IReadOnlyList<HudWatch> Watches=>watches;
        /// <summary>The warning line currently shown, or empty, for tests.</summary>
        public string Warning=>Time.realtimeSinceStartupAsDouble<warningUntil?warning:"";
        bool Cast(ushort tag,ulong subject,System.Func<ulong> cast)
        {
            string refused=HudCasts.Try(watches,tag,subject,cast);
            if(refused!=null) {Warn(refused);return false;}
            nextPoll=0;Casted?.Invoke(tag,subject);return true;
        }

        void OnEnable()
        {
            demo=GetComponent<SliceDemo>();reactions=GetComponent<Reactions>();
            audioCues=GetComponent<GodAudio>();if(audioCues==null) audioCues=gameObject.AddComponent<GodAudio>();
            settings=ScriptableObject.CreateInstance<PanelSettings>();theme=ScriptableObject.CreateInstance<ThemeStyleSheet>();
            settings.name="Game HUD panel";settings.themeStyleSheet=theme;settings.scaleMode=PanelScaleMode.ConstantPixelSize;settings.scale=SliceDemo.HudUnits;
            document=gameObject.AddComponent<UIDocument>();document.panelSettings=settings;
            demo.UiHitTest=OverHud;demo.Inspected+=OnInspected;demo.Cast+=OnCast;demo.WorldReplaced+=OnWorldReplaced;
        }
        void OnDisable()
        {
            if(demo!=null) {if(demo.UiHitTest==OverHud) demo.UiHitTest=null;demo.Inspected-=OnInspected;demo.Cast-=OnCast;demo.WorldReplaced-=OnWorldReplaced;}
            if(document!=null) Destroy(document);document=null;root=null;built=false;
            if(settings!=null) Destroy(settings);if(theme!=null) Destroy(theme);settings=null;theme=null;
            watches.Clear();seen.Clear();names.Clear();god=null;godWarned=false;goalWatch.Reset();nextGod=0;feed.Clear();feedLabels.Clear();speeds.Clear();shown=null;armed=Power.None;
            milestoneToast=null;milestoneLabel=null;eraOverlay=null;eraTitle=null;eraBody=null;crisisAlert=null;scenarioBtn=null;scaleBlockBtn=scaleGlobeBtn=scaleSolarBtn=menuToggle=logToggle=null;settingsDrawer=newsBar=scaleDock=scaleFadeOverlay=null;newsHeadline=scaleBenchmark=null;scaleSlider=null;powerButtons=scaleTickButtons=null;milestoneUntil=noticeHeadlineUntil=0;lastOrderTier=0;lastEraTier=0;lastScaleIdx=-2;lastQuantizedLog=-1;lastBenchmarkBand=-1;eraRequested=menuOpen=feedVisible=syncingSlider=false;lastNewsText=lastDemoNotice=lastScaleReadout=lastScalePlace="";lastShownScenario=(WorldScenario)(-1);
        }
        bool OverHud(Vector2 screen)
        {
            var panel=root?.panel;if(panel==null) return false;
            var picked=panel.Pick(RuntimePanelUtils.ScreenToPanel(panel,new Vector2(screen.x,Screen.height-screen.y)));
            return picked!=null&&picked!=root;
        }
        static VisualElement GlassBox(VisualElement parent)
        {
            var e=new VisualElement();var s=e.style;
            s.backgroundColor=Panel;s.paddingLeft=s.paddingRight=12;s.paddingTop=s.paddingBottom=9;
            s.borderTopLeftRadius=s.borderTopRightRadius=s.borderBottomLeftRadius=s.borderBottomRightRadius=10;
            s.borderLeftWidth=s.borderRightWidth=s.borderTopWidth=s.borderBottomWidth=1;
            s.borderLeftColor=s.borderRightColor=s.borderTopColor=s.borderBottomColor=Border;
            parent.Add(e);return e;
        }
        static Label Line(VisualElement parent,string text,Color colour,int size=13)
        {
            var l=new Label(text);l.style.color=colour;l.style.fontSize=size;l.style.whiteSpace=WhiteSpace.Normal;l.pickingMode=PickingMode.Ignore;parent.Add(l);return l;
        }
        static Button Action(VisualElement parent,string text,System.Action click)
        {
            var b=new Button(click) {text=text};var s=b.style;
            s.backgroundColor=IdleButton;s.color=Text;s.fontSize=13;s.marginRight=6;s.marginTop=4;s.paddingLeft=s.paddingRight=10;s.paddingTop=s.paddingBottom=5;
            s.borderTopLeftRadius=s.borderTopRightRadius=s.borderBottomLeftRadius=s.borderBottomRightRadius=6;
            s.borderLeftWidth=s.borderRightWidth=s.borderTopWidth=s.borderBottomWidth=1;s.borderLeftColor=s.borderRightColor=s.borderTopColor=s.borderBottomColor=Border;
            parent.Add(b);return b;
        }
        static VisualElement Row(VisualElement parent)
        {
            var r=new VisualElement();r.style.flexDirection=FlexDirection.Row;r.style.flexWrap=Wrap.Wrap;r.pickingMode=PickingMode.Ignore;parent.Add(r);return r;
        }
        void Build()
        {
            root=document.rootVisualElement;if(root==null) return;
            root.Clear();root.pickingMode=PickingMode.Ignore;root.style.flexGrow=1;
            // The runtime theme is empty, so text needs an explicit (built-in, always shipped) font.
            root.style.unityFontDefinition=FontDefinition.FromFont(Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"));

            // Floating world-space labels (added before panels so HUD panels render on top).
            for(int i=0;i<WorldLabelPool;i++)
            {
                var wl=new Label("");
                var wls=wl.style;
                wls.position=Position.Absolute;wls.fontSize=11;wls.color=Text;
                wls.backgroundColor=new Color(0.05f,0.07f,0.11f,0.72f);
                wls.paddingLeft=wls.paddingRight=5;wls.paddingTop=wls.paddingBottom=1;
                wls.borderTopLeftRadius=wls.borderTopRightRadius=wls.borderBottomLeftRadius=wls.borderBottomRightRadius=4;
                wls.display=DisplayStyle.None;
                wl.pickingMode=PickingMode.Ignore;
                root.Add(wl);
                worldLabels[i]=wl;
            }

            // Top-center Plague Inc.-style Breaking News Ticker.
            var newsHost=new VisualElement();var nhs=newsHost.style;nhs.position=Position.Absolute;nhs.left=nhs.right=0;nhs.top=10;nhs.alignItems=Align.Center;newsHost.pickingMode=PickingMode.Ignore;root.Add(newsHost);
            newsBar=GlassBox(newsHost);newsBar.pickingMode=PickingMode.Ignore;newsBar.style.maxWidth=460;newsBar.style.flexDirection=FlexDirection.Row;newsBar.style.alignItems=Align.Center;newsBar.style.paddingTop=5;newsBar.style.paddingBottom=5;
            var liveBadge=new Label("BREAKING");var lbs=liveBadge.style;lbs.backgroundColor=new Color(0.75f,0.16f,0.20f,0.95f);lbs.color=Text;lbs.fontSize=10;lbs.paddingLeft=lbs.paddingRight=6;lbs.paddingTop=lbs.paddingBottom=2;lbs.borderTopLeftRadius=lbs.borderTopRightRadius=lbs.borderBottomLeftRadius=lbs.borderBottomRightRadius=4;lbs.marginRight=8;liveBadge.pickingMode=PickingMode.Ignore;newsBar.Add(liveBadge);
            newsHeadline=Line(newsBar,"World simulation active — zoom or cast to shape history.",Text,12);newsHeadline.style.flexShrink=1;

            // Top-center milestone toast banner (below news ticker).
            var toastHost=new VisualElement();var ths=toastHost.style;ths.position=Position.Absolute;ths.left=ths.right=0;ths.top=52;ths.alignItems=Align.Center;toastHost.pickingMode=PickingMode.Ignore;root.Add(toastHost);
            milestoneToast=GlassBox(toastHost);milestoneToast.pickingMode=PickingMode.Ignore;milestoneToast.style.display=DisplayStyle.None;
            milestoneLabel=Line(milestoneToast,"",Accent,13);

            // Top-left compact bar: calendar, speed, scenario, and collapsible Menu drawer.
            controls=GlassBox(root);
            var cs=controls.style;cs.position=Position.Absolute;cs.left=12;cs.top=10;cs.width=248;
            calendar=Line(controls,"",Text,13);
            var time=Row(controls);
            speeds[0u]=Action(time,"Pause",()=>demo.SetSpeed(0u));
            speeds[1u]=Action(time,"1×",()=>demo.SetSpeed(1u));
            speeds[10u]=Action(time,"10×",()=>demo.SetSpeed(10u));
            speeds[100u]=Action(time,"100×",()=>demo.SetSpeed(100u));
            var quickRow=Row(controls);
            menuToggle=Action(quickRow,"Menu",()=>{menuOpen=!menuOpen;});
            scenarioBtn=Action(quickRow,"Scenario: Sandbox",()=>{demo.CycleScenario();RefreshScenarioButton();});
            settingsDrawer=new VisualElement();settingsDrawer.style.display=DisplayStyle.None;settingsDrawer.style.marginTop=4;controls.Add(settingsDrawer);
            var view=Row(settingsDrawer);
            Action(view,"Overview",demo.ResetView);
            Action(view,"Street",demo.RequestStreetView);
            Action(view,"Save",demo.SaveSlice);
            Action(view,"Load",demo.LoadSlice);
            statsToggle=Action(view,"Stats",ToggleStats);
            muteToggle=Action(view,"Sound",ToggleMute);
            earthToggle=Action(view,"Earth",ToggleEarth);
            Action(view,"Report",OpenEraReport);
            var scaleRow=Row(settingsDrawer);
            scaleBlockBtn=Action(scaleRow,"Block",()=>{if(demo.InGlobalRegion||demo.InPlanetGlobe||demo.InSolarSystem) demo.ReturnToBayRidge();});
            scaleGlobeBtn=Action(scaleRow,"Globe",()=>{if(!demo.InPlanetGlobe) demo.SwitchToPlanetGlobe();});
            scaleSolarBtn=Action(scaleRow,"Solar",()=>{if(!demo.InSolarSystem) demo.SwitchToSolarSystem();});
            Action(scaleRow,"Zoom +",demo.StepScaleIn);
            Action(scaleRow,"Zoom -",demo.StepScaleOut);
            notice=Line(controls,"",Accent,12);notice.style.marginTop=3;
            stats=Line(controls,"",Dim,10);stats.style.display=DisplayStyle.None;

            // Top-right floating Faith & Goals panel.
            faithPanel=GlassBox(root);
            var fs=faithPanel.style;fs.position=Position.Absolute;fs.right=12;fs.top=12;fs.width=270;
            faithMeter=Line(faithPanel,"Order 0",Accent,14);
            var track=new VisualElement();var ts=track.style;
            ts.height=6;ts.marginTop=5;ts.marginBottom=6;ts.backgroundColor=new Color(1f,1f,1f,0.12f);
            ts.borderTopLeftRadius=ts.borderTopRightRadius=ts.borderBottomLeftRadius=ts.borderBottomRightRadius=3;
            ts.overflow=Overflow.Hidden;track.pickingMode=PickingMode.Ignore;
            faithPanel.Add(track);
            faithFill=new VisualElement();var ffs=faithFill.style;
            ffs.height=6;ffs.width=Length.Percent(50f);ffs.backgroundColor=Accent;faithFill.pickingMode=PickingMode.Ignore;
            track.Add(faithFill);
            faithUnlocks=Line(faithPanel,HudText.Unlocks(0),Dim,11);faithUnlocks.style.marginBottom=2;
            faithSentiment=Line(faithPanel,HudText.Sentiment(null),Dim,11);faithSentiment.style.marginBottom=3;
            crisisAlert=Line(faithPanel,"CRISIS ESCALATED — stabilize order!",NegativeFaith,11);crisisAlert.style.display=DisplayStyle.None;crisisAlert.style.marginBottom=3;
            for(int i=0;i<GoalRows;i++) {goalLabels[i]=Line(faithPanel,"",Text,11);goalLabels[i].style.display=DisplayStyle.None;goalLabels[i].style.marginTop=2;}

            // Right-side floating Inspector Card (below Faith & Goals).
            card=GlassBox(root);
            var cds=card.style;cds.position=Position.Absolute;cds.right=12;cds.top=168;cds.width=290;cds.maxHeight=360;
            var head=Row(card);head.style.justifyContent=Justify.SpaceBetween;head.style.flexWrap=Wrap.NoWrap;
            cardTitle=Line(head,"",Accent,16);
            var buttons=Row(head);buttons.style.flexWrap=Wrap.NoWrap;
            follow=Action(buttons,"Follow",ToggleFollow);follow.style.marginTop=0;
            closeCard=Action(buttons,"Close",demo.ClearInspection);closeCard.style.marginTop=0;
            cardBody=Line(card,"",Text,13);cardBody.style.marginTop=3;
            cardFaith=Line(card,"",Dim,13);cardFaith.style.marginTop=2;
            var scroll=new ScrollView(ScrollViewMode.Vertical);scroll.style.flexGrow=1;scroll.style.marginTop=4;card.Add(scroll);schedule=scroll.contentContainer;

            // Bottom-left Story Feed (collapsed by default; toggled via Log button).
            feedPanel=GlassBox(root);
            var fps=feedPanel.style;fps.position=Position.Absolute;fps.left=12;fps.bottom=116;fps.width=310;fps.maxHeight=200;fps.overflow=Overflow.Hidden;fps.display=DisplayStyle.None;
            Line(feedPanel,"What's happening",Accent,13);
            feedEmpty=Line(feedPanel,"Choose an intervention below, then tap a target.",Dim,12);feedEmpty.style.marginTop=3;
            for(int i=0;i<FeedLines;i++) {var l=Line(feedPanel,"",Text,12);l.style.marginTop=2;feedLabels.Add(l);}

            // Bottom-center Scale of the Universe Slider + Power Dock.
            powerBar=new VisualElement();var p=powerBar.style;p.position=Position.Absolute;p.left=p.right=0;p.bottom=10;p.alignItems=Align.Center;powerBar.pickingMode=PickingMode.Ignore;root.Add(powerBar);
            hint=Line(powerBar,"",Accent,13);
            var hs=hint.style;hs.backgroundColor=new Color(0.06f,0.08f,0.12f,0.88f);hs.paddingLeft=hs.paddingRight=10;hs.paddingTop=hs.paddingBottom=3;
            hs.borderTopLeftRadius=hs.borderTopRightRadius=hs.borderBottomLeftRadius=hs.borderBottomRightRadius=6;hs.marginBottom=5;hs.display=DisplayStyle.None;

            scaleDock=GlassBox(powerBar);
            var sds=scaleDock.style;sds.width=500;sds.marginBottom=5;sds.paddingTop=6;sds.paddingBottom=6;
            var scaleHead=Row(scaleDock);scaleHead.style.justifyContent=Justify.SpaceBetween;scaleHead.style.alignItems=Align.Center;
            scaleLabel=Line(scaleHead,"10^2.2 m · Bay Ridge, NYC",Accent,12);
            cityRow=Row(scaleHead);cityRow.style.flexWrap=Wrap.NoWrap;
            regionTarget=Action(cityRow,"Target",()=>{if(demo.InSolarSystem) demo.CycleSolarBody(); else if(demo.InPlanetGlobe) demo.CyclePlanetCity(); else demo.CycleRegionTarget();});
            regionTarget.style.marginTop=0;regionTarget.style.fontSize=11;regionTarget.style.paddingTop=2;regionTarget.style.paddingBottom=2;
            enterCity=Action(cityRow,"Enter City",demo.EnterFocusedCity);
            enterCity.style.marginTop=0;enterCity.style.marginRight=0;enterCity.style.fontSize=11;enterCity.style.paddingTop=2;enterCity.style.paddingBottom=2;
            scaleBenchmark=Line(scaleDock,SliceDemo.FormatScaleBenchmark(3),Dim,10);scaleBenchmark.style.marginTop=1;

            scaleSlider=new Slider(SliceDemo.MinScaleLogM,SliceDemo.MaxScaleLogM) {value=2.2f};
            scaleSlider.style.marginTop=2;scaleSlider.style.marginBottom=2;
            scaleSlider.RegisterValueChangedCallback(evt=>{if(!syncingSlider) { demo.CancelScaleEase(); demo.SetScaleLogMeters(evt.newValue); }});
            scaleDock.Add(scaleSlider);

            var tickRow=Row(scaleDock);tickRow.style.justifyContent=Justify.SpaceBetween;
            var tVirus=Action(tickRow,"Virus",()=>demo.EaseToScaleLogMeters(-6.5f));
            var tHuman=Action(tickRow,"Human",()=>demo.EaseToScaleLogMeters(1.1f));
            var tBlock=Action(tickRow,"Block",()=>demo.EaseToScaleLogMeters(2.3f));
            var tEarth=Action(tickRow,"Earth",()=>demo.EaseToScaleLogMeters(7.1f));
            var tSolar=Action(tickRow,"Solar",()=>demo.EaseToScaleLogMeters(11.8f));
            var tGalaxy=Action(tickRow,"Milky Way",()=>demo.EaseToScaleLogMeters(21.0f));
            var tUniverse=Action(tickRow,"Universe",()=>demo.EaseToScaleLogMeters(26.0f));
            scaleTickButtons=new[]{tVirus,tHuman,tBlock,tEarth,tSolar,tGalaxy,tUniverse};
            foreach(var tb in scaleTickButtons)
            {
                tb.style.fontSize=10;tb.style.paddingLeft=5;tb.style.paddingRight=5;tb.style.paddingTop=1;tb.style.paddingBottom=1;tb.style.marginTop=0;tb.style.backgroundColor=new Color(1f,1f,1f,0.06f);
            }
            tUniverse.style.marginRight=0;

            var bar=GlassBox(powerBar);bar.style.flexDirection=FlexDirection.Row;bar.style.flexWrap=Wrap.Wrap;bar.style.justifyContent=Justify.Center;bar.style.paddingTop=6;bar.style.paddingBottom=7;
            bless=Action(bar,"Aid",ToggleBless);bless.style.fontSize=14;bless.style.marginTop=0;
            inspire=Action(bar,"Calm",ToggleInspire);inspire.style.fontSize=14;inspire.style.marginTop=0;
            dread=Action(bar,"Disrupt",ToggleDread);dread.style.fontSize=14;dread.style.marginTop=0;
            curse=Action(bar,"Infect",TogglePower);curse.style.fontSize=14;curse.style.marginTop=0;
            storm=Action(bar,"Storm",CastStorm);storm.style.fontSize=14;storm.style.marginTop=0;
            gather=Action(bar,"Gathering",ToggleGather);gather.style.fontSize=14;gather.style.marginTop=0;
            logToggle=Action(bar,"Log",()=>{feedVisible=!feedVisible;});logToggle.style.fontSize=13;logToggle.style.marginTop=0;logToggle.style.marginRight=0;
            powerButtons=new[]{bless,inspire,dread,curse,storm,gather};

            // Full-screen smooth scale cross-fade overlay.
            scaleFadeOverlay=new VisualElement();scaleFadeOverlay.pickingMode=PickingMode.Ignore;
            var sf=scaleFadeOverlay.style;sf.position=Position.Absolute;sf.left=sf.right=sf.top=sf.bottom=0;
            sf.backgroundColor=new Color(0.02f,0.03f,0.07f,1f);sf.opacity=0f;sf.display=DisplayStyle.None;
            root.Add(scaleFadeOverlay);

            // End-of-Era summary modal (added last so it renders and picks above all HUD panels).
            eraOverlay=new VisualElement();var eos=eraOverlay.style;
            eos.position=Position.Absolute;eos.left=eos.right=eos.top=eos.bottom=0;
            eos.backgroundColor=new Color(0.02f,0.03f,0.06f,0.68f);
            eos.alignItems=Align.Center;eos.justifyContent=Justify.Center;
            eos.display=DisplayStyle.None;
            root.Add(eraOverlay);
            var eraCard=GlassBox(eraOverlay);eraCard.style.width=380;eraCard.style.maxWidth=Length.Percent(90f);
            eraTitle=Line(eraCard,"Era Milestone",Accent,16);
            eraBody=Line(eraCard,"",Text,13);eraBody.style.marginTop=6;eraBody.style.marginBottom=8;
            var eraActions=Row(eraCard);
            var contBtn=Action(eraActions,"Continue",()=>{eraDismissed=true;eraRequested=false;if(eraOverlay!=null) eraOverlay.style.display=DisplayStyle.None;});
            contBtn.style.marginTop=0;
            var nextScenBtn=Action(eraActions,"Next Scenario",()=>{demo.CycleScenario();RefreshScenarioButton();eraDismissed=true;eraRequested=false;if(eraOverlay!=null) eraOverlay.style.display=DisplayStyle.None;});
            nextScenBtn.style.marginTop=0;nextScenBtn.style.marginRight=0;
            built=true;
        }
        void Warn(string text) {warning=text;warningUntil=Time.realtimeSinceStartupAsDouble+3;}
        void OnInspected(SliceInspection r)
        {
            if(armed==Power.None) return;
            if(armed==Power.Gather)
            {
                var geometry=demo.Geometry;
                if(r.Kind!=2||geometry==null||!geometry.IsFeatured(r.Id)) {Warn("Gatherings need a home: tap a building.");return;}
                if(Cast(HudCasts.GatherTag,r.Id,()=>demo.Gather(r.Id,GatherUs))) armed=Power.None;
                return;
            }
            if(r.Kind!=1) {Warn(armed==Power.Bless?"Aid needs a person: tap a resident.":(armed==Power.Inspire||armed==Power.Dread)?"Calm and Disrupt need a person: tap a resident.":"Outbreaks need a person: tap a resident.");return;}
            if(armed==Power.Bless)
            {
                if(Cast(HudCasts.BlessTag,r.Id,()=>demo.Bless(r.Id))) armed=Power.None;
                return;
            }
            if(armed==Power.Inspire||armed==Power.Dread)
            {
                if(Cast(HudCasts.WhisperTag,r.Id,()=>demo.Whisper(r.Id,armed==Power.Inspire))) armed=Power.None;
                return;
            }
            // Fresh tap sample has no root, so this applies the curse exactly once.
            if(demo.InspectIllness()) armed=Power.None;else Warn(HudCasts.Rejected);
        }
        void OnCast(ulong subject,ulong root) {HudCasts.Watch(watches,HudCasts.CurseTag,subject,root);nextPoll=0;Casted?.Invoke(HudCasts.CurseTag,subject);}
        /// <summary>Follow the resident on the card, or stop following.</summary>
        public void ToggleFollow()
        {
            var r=demo.CurrentInspection;if(reactions==null||r==null||r.Kind!=1) return;
            reactions.Follow(reactions.Following==r.Id?0:r.Id);
        }
        void OnWorldReplaced()
        {
            watches.Clear();seen.Clear();names.Clear();goalWatch.Reset();god=null;godWarned=false;nextGod=0;Add("Loaded a saved world.");
        }
        string NameOf(ulong id)
        {
            if(!names.TryGetValue(id,out var name)) {name=demo.ResidentName(id);names[id]=name;}
            return name;
        }
        void Add(string line)
        {
            feed.Insert(0,line);if(feed.Count>FeedLines) feed.RemoveAt(feed.Count-1);
        }
        void Poll()
        {
            foreach(var w in watches)
            {
                if(w.Done) continue;
                SliceConsequences c;
                try {c=demo.Consequences(w.Subject,w.Root,w.RootTag);} catch(System.Exception) {w.Done=true;continue;}
                foreach(var e in c.Events)
                {
                    if(!seen.Add(e.Id)) continue;
                    ConsequenceSeen?.Invoke(e,c);
                    string line=HudText.Feed(e,NameOf,c.RootTag);if(line!=null) Add(line);
                }
                w.Done=HudText.Finished(c);
            }
            watches.RemoveAll(w=>w.Done);
        }
        /// <summary>Reads faith and goals (at most once a second), refreshes the meter, goal rows and card line, and
        /// adds a feed line when a goal turns done between two polls of the same day.</summary>
        void PollGod(double now)
        {
            if(demo.InGlobalRegion||demo.InPlanetGlobe||demo.InSolarSystem||demo.InCosmicScale) {nextGod=now+PollSeconds;return;}
            SliceGod g;
            try {g=demo.God();} catch(System.Exception e) {nextGod=now+PollSeconds;if(!godWarned) {godWarned=true;Debug.LogWarning("Faith poll failed: "+e.Message);}return;}
            nextGod=now+PollSeconds;
            int n=System.Math.Min(g.Goals.Length,GoalRows);
            completedGoals.Clear();goalWatch.Update(g,completedGoals);
            foreach(var c in completedGoals) {Add(HudText.GoalComplete(c));GoalCompleted?.Invoke(c);ShowMilestone("Goal Complete: "+HudText.GoalComplete(c));}
            int tier=g.BlockFaith>=50?2:g.BlockFaith>=25?1:g.BlockFaith<=-50?-2:g.BlockFaith<=-25?-1:0;
            if(tier!=0&&tier!=lastOrderTier)
            {
                lastOrderTier=tier;
                string msg=tier==1?"Order +25 reached: Stability Ripple unlocked!":tier==2?"Order +50 reached: High-order golden neighborhood!":tier==-1?"Disorder -25 reached: Unrest contagion rising!":"Disorder -50 reached: Neighborhood crisis state!";
                ShowMilestone(msg);
            }
            demo.EvaluateCrisisChain((int)g.BlockFaith,demo.IsWeatherStormActive);
            if((tier==2||tier==-2)&&tier!=lastEraTier)
            {
                lastEraTier=tier;eraDismissed=false;
                if(eraTitle!=null) eraTitle.text=tier==2?"Golden Era Reached":"Crisis Era Triggered";
                if(eraBody!=null) eraBody.text=tier==2
                    ?"Order reached "+g.BlockFaith+" in "+demo.ScenarioLabel+" mode. Neighborhood cohesion is flourishing."
                    :"Order fell to "+g.BlockFaith+" in "+demo.ScenarioLabel+" mode. Unrest and cascading strain dominate.";
                eraOverlay?.BringToFront();
            }
            god=g;
            faithMeter.text=HudText.Faith(g.BlockFaith);
            faithUnlocks.text=HudText.Unlocks(g.BlockFaith);
            faithSentiment.text=HudText.Sentiment(g);
            float pct=Mathf.Clamp((g.BlockFaith+100)*0.5f,4f,100f);
            faithFill.style.width=Length.Percent(pct);
            faithFill.style.backgroundColor=g.BlockFaith>=0?Accent:NegativeFaith;
            for(int i=0;i<GoalRows;i++)
            {
                bool on=i<n;goalLabels[i].style.display=on?DisplayStyle.Flex:DisplayStyle.None;
                if(on) goalLabels[i].text=HudText.GoalLine(g.Goals[i]);
            }
            UpdateCardFaith();
        }
        void UpdateCardFaith()
        {
            var r=shown;
            if(r==null||god==null) {cardFaith.style.display=DisplayStyle.None;return;}
            if(r.Kind==1)
            {
                cardFaith.style.display=DisplayStyle.Flex;
                cardFaith.text=HudText.CardFaith(god.FaithOf(r.Id));
                return;
            }
            if(r.Kind==2)
            {
                var frame=demo.CurrentFrame;long sum=0;int count=0;
                for(int i=0;i<frame.Population;i++) if(frame.Residents[i].Governing==r.Id) {sum+=god.FaithOf(frame.Residents[i].Id);count++;}
                int mean=count==0?0:(int)(sum/count);
                cardFaith.style.display=DisplayStyle.Flex;
                cardFaith.text=HudText.BuildingMood(mean,count);
                return;
            }
            cardFaith.style.display=DisplayStyle.None;
        }
        void Update()
        {
            if(document==null||demo==null) return;
            if(settings.scale!=SliceDemo.HudUnits) settings.scale=SliceDemo.HudUnits;
            if(!built) {Build();if(!built) return;}
            if(armed!=Power.None&&(Input.GetKeyDown(KeyCode.Escape)||Input.GetMouseButtonDown(1))) armed=Power.None;
            if(!Input.GetKey(KeyCode.LeftCommand)&&!Input.GetKey(KeyCode.LeftControl))
            {
                if(Input.GetKeyDown(KeyCode.Space)) demo.SetSpeed(demo.ActiveScale==0u?1u:0u);
                else if(Input.GetKeyDown(KeyCode.Alpha1)) demo.SetSpeed(1u);
                else if(Input.GetKeyDown(KeyCode.Alpha2)) demo.SetSpeed(10u);
                else if(Input.GetKeyDown(KeyCode.Alpha3)) demo.SetSpeed(100u);
                else if(Input.GetKeyDown(KeyCode.Equals)||Input.GetKeyDown(KeyCode.KeypadPlus)) demo.StepScaleIn();
                else if(Input.GetKeyDown(KeyCode.Minus)||Input.GetKeyDown(KeyCode.KeypadMinus)) demo.StepScaleOut();
                else if(Input.GetKeyDown(KeyCode.M)) ToggleMute();
                else if(Input.GetKeyDown(KeyCode.R)) OpenEraReport();
            }
            double now=Time.realtimeSinceStartupAsDouble;
            // A new cast polls once at any speed (its events are already committed); repeats
            // wait while paused, since chains cannot progress and each poll forces a pacing boundary.
            if(watches.Count>0&&now>=nextPoll&&(nextPoll==0||demo.CurrentFrame.Scale!=0)) {Poll();nextPoll=now+PollSeconds;}
            if(now>=nextGod) PollGod(now);
            Refresh();
        }
        void StylePowerButton(Button b,Power p)
        {
            bool isArmed=armed==p;
            b.style.backgroundColor=isArmed?ArmedButton:IdleButton;
            Color border=isArmed?Accent:Border;
            b.style.borderLeftColor=b.style.borderRightColor=b.style.borderTopColor=b.style.borderBottomColor=border;
        }
        void Refresh()
        {
            calendar.text=demo.CalendarText;
            notice.text=demo.Notice;
            notice.style.display=string.IsNullOrEmpty(demo.Notice)?DisplayStyle.None:DisplayStyle.Flex;
            stats.style.display=statsVisible?DisplayStyle.Flex:DisplayStyle.None;
            if(statsVisible) stats.text=demo.StatusText;
            statsToggle.style.backgroundColor=statsVisible?ActiveSpeed:IdleButton;
            if(muteToggle!=null)
            {
                bool muted=IsMuted;
                muteToggle.text=muted?"Muted":"Sound";
                muteToggle.style.backgroundColor=muted?ArmedButton:IdleButton;
            }
            if(settingsDrawer!=null) settingsDrawer.style.display=menuOpen?DisplayStyle.Flex:DisplayStyle.None;
            if(menuToggle!=null) menuToggle.style.backgroundColor=menuOpen?ActiveSpeed:IdleButton;
            if(logToggle!=null) logToggle.style.backgroundColor=feedVisible?ActiveSpeed:IdleButton;
            if(cityRow!=null) cityRow.style.display=DisplayStyle.Flex;
            if(earthToggle!=null)
            {
                bool supported=demo.EarthBackdrop!=null&&demo.EarthBackdrop.IsSupported;
                earthToggle.style.display=supported?DisplayStyle.Flex:DisplayStyle.None;
                bool earthOn=supported&&demo.EarthBackdrop.BackdropEnabled;
                earthToggle.style.backgroundColor=earthOn?ActiveSpeed:IdleButton;
            }

            uint current=demo.ActiveScale;
            foreach(var pair in speeds) pair.Value.style.backgroundColor=pair.Key==current?ActiveSpeed:IdleButton;

            StylePowerButton(curse,Power.Curse);
            StylePowerButton(bless,Power.Bless);
            StylePowerButton(inspire,Power.Inspire);
            StylePowerButton(dread,Power.Dread);
            StylePowerButton(gather,Power.Gather);
            gather.text=(demo.InPlanetGlobe||demo.InSolarSystem)?"Warp +30d":demo.InGlobalRegion?"Outage":"Gathering";
            float logM=demo.ScaleLogMeters;
            int qLog=Mathf.RoundToInt(logM*10f);
            string place=demo.ScaleLabel;
            if(qLog!=lastQuantizedLog||place!=lastScalePlace)
            {
                lastQuantizedLog=qLog;lastScalePlace=place;
                lastScaleReadout=SliceDemo.FormatScaleReadoutWithSpan(logM,place);
                if(scaleLabel!=null) scaleLabel.text=lastScaleReadout;
            }
            int benchBand=SliceDemo.GetScaleBenchmarkBand(logM);
            if(benchBand!=lastBenchmarkBand)
            {
                lastBenchmarkBand=benchBand;
                if(scaleBenchmark!=null) scaleBenchmark.text=SliceDemo.FormatScaleBenchmark(benchBand);
            }
            if(scaleSlider!=null)
            {
                syncingSlider=true;
                scaleSlider.SetValueWithoutNotify(logM);
                syncingSlider=false;
            }
            if(scaleFadeOverlay!=null)
            {
                float fade=demo.ScaleCrossfadeAlpha;
                scaleFadeOverlay.style.display=fade>0.01f?DisplayStyle.Flex:DisplayStyle.None;
                scaleFadeOverlay.style.opacity=fade;
            }
            int scaleIdx=demo.InCosmicScale?(demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen?5:demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse?4:3):demo.InSolarSystem?2:demo.InPlanetGlobe?1:demo.InGlobalRegion?-1:0;
            if(scaleIdx!=lastScaleIdx)
            {
                lastScaleIdx=scaleIdx;
                if(scaleBlockBtn!=null) scaleBlockBtn.style.backgroundColor=scaleIdx==0?ActiveSpeed:IdleButton;
                if(scaleGlobeBtn!=null) scaleGlobeBtn.style.backgroundColor=scaleIdx==1?ActiveSpeed:IdleButton;
                if(scaleSolarBtn!=null) scaleSolarBtn.style.backgroundColor=scaleIdx==2?ActiveSpeed:IdleButton;
                if(scaleIdx==1)
                {
                    bless.text="Relief";inspire.text="Lockdown";dread.text="Disaster";curse.text="Pandemic";storm.text="Heatwave";gather.text="Warp +30d";
                }
                else if(scaleIdx==2)
                {
                    bless.text="Stabilize";inspire.text="Cool Sun";dread.text="Solar Flare";curse.text="Asteroid";storm.text="CME Storm";gather.text="Warp +30d";
                }
                else if(scaleIdx==-1)
                {
                    bless.text="Aid";inspire.text="Calm";dread.text="Disrupt";curse.text="Infect";storm.text="Storm";gather.text="Outage";
                }
                else
                {
                    bless.text="Aid";inspire.text="Calm";dread.text="Disrupt";curse.text="Infect";storm.text="Storm";gather.text="Gathering";
                }
            }
            if(crisisAlert!=null) crisisAlert.style.display=demo.CrisisEscalated?DisplayStyle.Flex:DisplayStyle.None;
            if(enterCity!=null) enterCity.style.display=(demo.InPlanetGlobe&&demo.ActivePlanet!=null&&demo.ActivePlanet.SelectedCity.PlayableTile!=0)?DisplayStyle.Flex:DisplayStyle.None;
            if(regionTarget!=null)
            {
                regionTarget.style.display=(demo.InGlobalRegion||demo.InPlanetGlobe||demo.InSolarSystem)?DisplayStyle.Flex:DisplayStyle.None;
                if(demo.InCosmicScale&&demo.ActiveCosmic!=null)
            {
                bool micro=demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen;
                bool univ=demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse;
                faithMeter.text=demo.ActiveCosmic.DisplayName;
                faithFill.style.width=Length.Percent(100f);
                faithFill.style.backgroundColor=micro?NegativeFaith:Accent;
                faithUnlocks.text=micro?"Scale: 10^-7 m (Virus & Host Cells)":univ?"Scale: 10^26 m (93B light-years)":"Scale: 10^21 m (105,700 light-years)";
                faithSentiment.text=micro?"Cellular transmission & immunity layer":univ?"~2 trillion galaxies · Cosmic Web":"~100-400B stars · Orion Arm (Sun)";
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InSolarSystem&&demo.ActiveSolar!=null)
                {
                    regionTarget.text="Body: "+demo.ActiveSolar.SelectedBodyName;
                }
                else if(demo.InPlanetGlobe&&demo.ActivePlanet!=null)
                {
                    regionTarget.text="City: "+demo.ActivePlanet.SelectedCityName;
                }
                else if(demo.InGlobalRegion&&demo.ActiveRegion!=null)
                {
                    ulong tid=demo.ActiveRegion.SelectedBuildingId!=0?demo.ActiveRegion.SelectedBuildingId:demo.ActiveRegion.PrimaryBuildingId;
                    regionTarget.text="Target #"+tid;
                }
            }

            if(demo.InCosmicScale&&demo.ActiveCosmic!=null)
            {
                bool micro=demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen;
                bool univ=demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse;
                faithMeter.text=demo.ActiveCosmic.DisplayName;
                faithFill.style.width=Length.Percent(100f);
                faithFill.style.backgroundColor=micro?NegativeFaith:Accent;
                faithUnlocks.text=micro?"Scale: 10^-7 m (Virus & Host Cells)":univ?"Scale: 10^26 m (93B light-years)":"Scale: 10^21 m (105,700 light-years)";
                faithSentiment.text=micro?"Cellular transmission & immunity layer":univ?"~2 trillion galaxies · Cosmic Web":"~100-400B stars · Orion Arm (Sun)";
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InSolarSystem&&demo.ActiveSolar!=null)
            {
                var sol=demo.ActiveSolar;
                var s=sol.LastSummary;
                var body=sol.SelectedBody;
                faithMeter.text="Solar System · Day "+s.Day+" (Flux "+s.SolarFluxWm2.ToString("F0",System.Globalization.CultureInfo.InvariantCulture)+" W/m2)";
                faithFill.style.width=Length.Percent(Mathf.Clamp((s.EarthOrderDelta+100)*0.5f,4f,100f));
                faithFill.style.backgroundColor=s.EarthOrderDelta>=0?Accent:NegativeFaith;
                faithUnlocks.text=body.NameText()+": "+body.DistanceSunAu.ToString("F2",System.Globalization.CultureInfo.InvariantCulture)+" AU · "+body.OrbitalSpeedKms.ToString("F1",System.Globalization.CultureInfo.InvariantCulture)+" km/s · R="+body.RadiusKm.ToString("F0",System.Globalization.CultureInfo.InvariantCulture)+" km";
                faithSentiment.text="Earth Order "+s.EarthOrderDelta+" · Temp "+(s.EarthTempDeltaMdegC/1000.0).ToString("+0.00;-0.00;0.00",System.Globalization.CultureInfo.InvariantCulture)+"C · Storm "+(s.GeomagneticStormActive!=0?"ON":"off");
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InPlanetGlobe&&demo.ActivePlanet!=null)
            {
                var p=demo.ActivePlanet;
                var s=p.LastSummary;
                var st=p.Status;
                faithMeter.text=PlanetStatusText.Meter(st,s.Day);
                faithFill.style.width=Length.Percent(PlanetStatusText.FillPercent(st));
                faithFill.style.backgroundColor=st.WorldStatus==0?Accent:NegativeFaith;
                faithUnlocks.text=PlanetStatusText.Toll(st,p.InfectedCityCount,p.DisasterCityCount,p.SpreadingCorridorCount);
                faithSentiment.text="Order "+s.GlobalOrder+" · "+(s.TotalPopulation/1_000_000.0).ToString("F1",System.Globalization.CultureInfo.InvariantCulture)+"M alive · Temp "+(s.TempAnomalyMdegC/1000.0).ToString("+0.00;-0.00;0.00",System.Globalization.CultureInfo.InvariantCulture)+"C · Cure "+Mathf.RoundToInt(p.CureProgressPct)+"%";
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InGlobalRegion&&demo.ActiveRegion!=null)
            {
                var reg=demo.ActiveRegion;
                var s=reg.LastSummary;
                var st=reg.LastSocietyStats;
                faithMeter.text="Order "+s.OrderScore+" ("+reg.ActiveCityName+")";
                faithFill.style.width=Length.Percent(Mathf.Clamp((s.OrderScore+100)*0.5f,4f,100f));
                faithFill.style.backgroundColor=s.OrderScore>=0?Accent:NegativeFaith;
                faithUnlocks.text=st.HouseholdCount+" households · $"+(st.MedianSavingsCents/100)+" median · "+st.DistressedHouseholds+" distressed";
                faithSentiment.text=s.TotalResidents+" residents · "+s.SickCount+" sick · "+st.GoalsCompleted+"/"+st.GoalsTotal+" goals";
                int gn=System.Math.Min(reg.GoalCount,GoalRows);
                for(int i=0;i<GoalRows;i++)
                {
                    bool on=i<gn;
                    goalLabels[i].style.display=on?DisplayStyle.Flex:DisplayStyle.None;
                    if(on)
                    {
                        var g=reg.GetGoal(i);
                        string tag=g.Polarity>0?"Order":g.Polarity<0?"Disorder":"Resilience";
                        string mark=g.Completed!=0?"[x] ":"[ ] ";
                        goalLabels[i].text=mark+"["+tag+"] "+g.TitleText()+" ("+g.Progress+"/"+g.Target+")";
                    }
                }
            }

            string hintText=Time.realtimeSinceStartupAsDouble<warningUntil?warning:armed==Power.Gather?"Tap a building to cast.":armed!=Power.None?"Tap a resident to cast.":"";
            hint.text=hintText;
            hint.style.display=string.IsNullOrEmpty(hintText)?DisplayStyle.None:DisplayStyle.Flex;

            var inspection=demo.CurrentInspection;
            if(inspection!=shown)
            {
                shown=inspection;schedule.Clear();
                if(inspection!=null)
                {
                    cardTitle.text=inspection.Kind==1?HudText.Name(inspection):"Building";
                    cardBody.text=inspection.Kind==1?HudText.Resident(inspection):HudText.Building(inspection);
                    if(inspection.Kind==1) {Line(schedule,"Today",Accent,12);foreach(var row in HudText.TodaySchedule(inspection)) Line(schedule,row,Dim,12);}
                }
                UpdateCardFaith();
            }
            card.style.display=inspection!=null?DisplayStyle.Flex:DisplayStyle.None;
            bool resident=inspection!=null&&inspection.Kind==1&&reactions!=null;
            follow.style.display=resident?DisplayStyle.Flex:DisplayStyle.None;
            if(resident) follow.text=reactions.Following==inspection.Id?"Stop following":"Follow";

            float logicalWidth=Screen.width/SliceDemo.HudUnits;
            bool narrow=logicalWidth<900,phone=logicalWidth<520;
            feedPanel.style.display=(feedVisible&&!(narrow&&inspection!=null))?DisplayStyle.Flex:DisplayStyle.None;
            if(scaleDock!=null) scaleDock.style.width=phone?Mathf.Max(180f,logicalWidth-24f):500f;
            if(scaleTickButtons!=null) foreach(var tb in scaleTickButtons)
            {
                if(tb==null) continue;
                tb.style.fontSize=phone?9:10;tb.style.paddingLeft=tb.style.paddingRight=phone?3:5;
            }
            if(phone)
            {
                float fullWidth=Mathf.Max(180f,logicalWidth-24f);
                controls.style.width=fullWidth;
                float controlsH=controls.layout.height>10f?controls.layout.height:150f;
                faithPanel.style.top=Mathf.Ceil(controlsH)+16f;
                faithPanel.style.width=fullWidth;
                float faithH=faithPanel.layout.height>10f?faithPanel.layout.height:120f;
                card.style.top=Mathf.Ceil(controlsH+faithH)+24f;
                card.style.width=fullWidth;
                feedPanel.style.bottom=136;
                feedPanel.style.width=fullWidth;
                feedPanel.style.maxHeight=76;
                if(powerButtons!=null) foreach(var pb in powerButtons)
                {
                    if(pb==null) continue;
                    pb.style.fontSize=12;pb.style.paddingLeft=7;pb.style.paddingRight=7;pb.style.marginRight=pb==gather?0:4;
                }
            }
            else
            {
                controls.style.width=narrow?215:248;
                faithPanel.style.top=10;
                faithPanel.style.width=narrow?210:250;
                card.style.top=198;
                card.style.width=narrow?220:280;
                feedPanel.style.bottom=126;
                feedPanel.style.width=310;
                feedPanel.style.maxHeight=200;
                if(powerButtons!=null) foreach(var pb in powerButtons)
                {
                    if(pb==null) continue;
                    pb.style.fontSize=14;pb.style.paddingLeft=10;pb.style.paddingRight=10;pb.style.marginRight=pb==gather?0:6;
                }
            }
            if(demo.InCosmicScale&&demo.ActiveCosmic!=null)
            {
                bool micro=demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen;
                bool univ=demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse;
                faithMeter.text=demo.ActiveCosmic.DisplayName;
                faithFill.style.width=Length.Percent(100f);
                faithFill.style.backgroundColor=micro?NegativeFaith:Accent;
                faithUnlocks.text=micro?"Scale: 10^-7 m (Virus & Host Cells)":univ?"Scale: 10^26 m (93B light-years)":"Scale: 10^21 m (105,700 light-years)";
                faithSentiment.text=micro?"Cellular transmission & immunity layer":univ?"~2 trillion galaxies · Cosmic Web":"~100-400B stars · Orion Arm (Sun)";
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InSolarSystem&&demo.ActiveSolar!=null)
            {
                var sol=demo.ActiveSolar;
                int eCount=sol.EventCount;
                feedEmpty.style.display=eCount==0?DisplayStyle.Flex:DisplayStyle.None;
                for(int i=0;i<feedLabels.Count;i++)
                {
                    if(i<eCount)
                    {
                        var e=sol.GetEvent(eCount-1-i);
                        string cause=e.CauseSeq!=0?" (cause #"+e.CauseSeq+")":"";
                        feedLabels[i].text="#"+e.Seq+" [d="+e.Day+"] "+e.KindText()+": "+e.DetailText()+cause;
                    }
                    else feedLabels[i].text="";
                }
            }
            else if(demo.InPlanetGlobe&&demo.ActivePlanet!=null)
            {
                var p=demo.ActivePlanet;
                int eCount=p.EventCount;
                feedEmpty.style.display=eCount==0?DisplayStyle.Flex:DisplayStyle.None;
                for(int i=0;i<feedLabels.Count;i++)
                {
                    if(i<eCount)
                    {
                        var e=p.GetEvent(eCount-1-i);
                        string cause=e.CauseSeq!=0?" (cause #"+e.CauseSeq+")":"";
                        feedLabels[i].text="#"+e.Seq+" [d="+e.Day+"] "+e.KindText()+": "+e.DetailText()+cause;
                    }
                    else feedLabels[i].text="";
                }
            }
            else if(demo.InGlobalRegion&&demo.ActiveRegion!=null)
            {
                var reg=demo.ActiveRegion;
                int eCount=reg.EventCount;
                feedEmpty.style.display=eCount==0?DisplayStyle.Flex:DisplayStyle.None;
                for(int i=0;i<feedLabels.Count;i++)
                {
                    if(i<eCount)
                    {
                        var e=reg.GetEvent(eCount-1-i);
                        string cause=e.CauseSeq!=0?" (cause #"+e.CauseSeq+")":"";
                        feedLabels[i].text="#"+e.Seq+" [t="+e.Tick+"] "+e.KindText()+": "+e.DetailText()+cause;
                    }
                    else feedLabels[i].text="";
                }
            }
            else
            {
                feedEmpty.style.display=feed.Count==0?DisplayStyle.Flex:DisplayStyle.None;
                for(int i=0;i<feedLabels.Count;i++) feedLabels[i].text=i<feed.Count?feed[i]:"";
            }
            if(milestoneToast!=null) milestoneToast.style.display=Time.realtimeSinceStartupAsDouble<milestoneUntil?DisplayStyle.Flex:DisplayStyle.None;
            if(newsHeadline!=null)
            {
                double nowTime=Time.realtimeSinceStartupAsDouble;
                if(demo.Notice!=lastDemoNotice)
                {
                    lastDemoNotice=demo.Notice;
                    if(!string.IsNullOrEmpty(lastDemoNotice)) noticeHeadlineUntil=nowTime+4.5;
                }
                string headline=!string.IsNullOrEmpty(demo.Notice)&&nowTime<noticeHeadlineUntil
                    ?demo.Notice
                    :demo.InPlanetGlobe&&demo.ActivePlanet!=null&&demo.ActivePlanet.EventCount>0
                    ?demo.ActivePlanet.GetEvent(demo.ActivePlanet.EventCount-1).KindText()+": "+demo.ActivePlanet.GetEvent(demo.ActivePlanet.EventCount-1).DetailText()
                    :!string.IsNullOrEmpty(demo.Notice)
                    ?demo.Notice
                    :feed.Count>0?feed[0]:"World simulation active — zoom or cast to shape history.";
                if(headline!=lastNewsText) {lastNewsText=headline;newsHeadline.text=headline;}
            }
            if(eraOverlay!=null) eraOverlay.style.display=(!eraDismissed&&(lastEraTier!=0||eraRequested))?DisplayStyle.Flex:DisplayStyle.None;
            if(demo.ActiveScenario!=lastShownScenario) RefreshScenarioButton();
            if(demo.InGlobalRegion&&demo.ActiveRegion!=null)
            {
                var regSummary=demo.ActiveRegion.LastSummary;
                demo.EvaluateCrisisChain(regSummary.OrderScore,regSummary.StormActive!=0||regSummary.SickCount>10);
            }
            UpdateWorldLabels();
            if(audioCues!=null)
            {
                bool inSpace=demo.InPlanetGlobe||demo.InSolarSystem||demo.InCosmicScale;
                bool stormActive=demo.IsWeatherStormActive||(demo.InSolarSystem?(demo.ActiveSolar!=null&&demo.ActiveSolar.LastSummary.GeomagneticStormActive!=0):demo.InGlobalRegion&&(demo.ActiveRegion!=null&&demo.ActiveRegion.LastSummary.StormActive!=0));
                audioCues.UpdateAmbience(inSpace,stormActive);
            }
        }
        void ShowMilestone(string text)
        {
            if(milestoneLabel==null) return;
            milestoneLabel.text=text;
            milestoneUntil=Time.realtimeSinceStartupAsDouble+4.0;
        }
        void RefreshScenarioButton()
        {
            lastShownScenario=demo.ActiveScenario;
            if(scenarioBtn!=null) scenarioBtn.text="Scenario: "+demo.ScenarioLabel;
        }
        void OpenEraReport()
        {
            eraRequested=true;eraDismissed=false;
            if(eraTitle!=null) eraTitle.text="Era Report · "+demo.ScenarioLabel;
            if(eraBody!=null)
            {
                string orderText=demo.InCosmicScale&&demo.ActiveCosmic!=null
                    ?(demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen?"Pathogen & Cells · 100 nm":demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse?"Observable Universe · 93B ly":"Milky Way · 105,700 ly")
                    :demo.InSolarSystem&&demo.ActiveSolar!=null
                    ?"Day "+demo.ActiveSolar.LastSummary.Day+(demo.ActiveSolar.LastSummary.GeomagneticStormActive!=0?" · Solar storm":" · Quiet sun")
                    :demo.InGlobalRegion&&demo.ActiveRegion!=null
                    ?"Order "+demo.ActiveRegion.LastSummary.OrderScore
                    :demo.InPlanetGlobe&&demo.ActivePlanet!=null
                    ?"Global Order "+demo.ActivePlanet.LastSummary.GlobalOrder
                    :god!=null?"Faith "+god.BlockFaith:"Faith 0";
                string crisisText=demo.CrisisEscalated?"Crisis chain active":"Stable";
                eraBody.text="Scale: "+demo.ScaleLabel+"\n"+orderText+" · "+crisisText;
            }
            eraOverlay?.BringToFront();
        }
        void UpdateWorldLabels()
        {
            var panel=root?.panel;
            var cam=Camera.main;
            if(panel==null||cam==null) { HideWorldLabels(0); return; }
            if(demo.InPlanetGlobe&&demo.ActivePlanet!=null)
            {
                var p=demo.ActivePlanet;
                int count=System.Math.Min(p.CityCount,WorldLabelPool);
                Vector3 camPos=cam.transform.position;
                int placed=0;
                for(int i=0;i<count;i++)
                {
                    Vector3 wp=p.GetCityWorldPosition(i);
                    Vector3 n=p.GetCityNormal(i);
                    if(Vector3.Dot(n,(camPos-wp).normalized)<0.08f) { worldLabels[i].style.display=DisplayStyle.None; continue; }
                    Vector3 sp=cam.WorldToScreenPoint(wp);
                    if(sp.z<=0f) { worldLabels[i].style.display=DisplayStyle.None; continue; }
                    Vector2 pp=RuntimePanelUtils.ScreenToPanel(panel,new Vector2(sp.x,Screen.height-sp.y));
                    Vector2 pos=PlaceNonOverlappingLabel(new Vector2(pp.x+8f,pp.y-10f),placed);
                    placedLabels[placed++]=pos;
                    var c=p.GetCity(i);
                    worldLabels[i].text=c.NameText();
                    worldLabels[i].style.color=c.Id==p.SelectedCityId?Accent:c.PlayableTile!=0?PlayableCyan:Text;
                    worldLabels[i].style.left=pos.x;
                    worldLabels[i].style.top=pos.y;
                    worldLabels[i].style.display=DisplayStyle.Flex;
                }
                HideWorldLabels(count);
                return;
            }
            if(demo.InCosmicScale&&demo.ActiveCosmic!=null)
            {
                bool micro=demo.ActiveCosmic.Tier==CosmicTier.MicroPathogen;
                bool univ=demo.ActiveCosmic.Tier==CosmicTier.ObservableUniverse;
                faithMeter.text=demo.ActiveCosmic.DisplayName;
                faithFill.style.width=Length.Percent(100f);
                faithFill.style.backgroundColor=micro?NegativeFaith:Accent;
                faithUnlocks.text=micro?"Scale: 10^-7 m (Virus & Host Cells)":univ?"Scale: 10^26 m (93B light-years)":"Scale: 10^21 m (105,700 light-years)";
                faithSentiment.text=micro?"Cellular transmission & immunity layer":univ?"~2 trillion galaxies · Cosmic Web":"~100-400B stars · Orion Arm (Sun)";
                for(int i=0;i<GoalRows;i++) goalLabels[i].style.display=DisplayStyle.None;
            }
            else if(demo.InSolarSystem&&demo.ActiveSolar!=null)
            {
                var sol=demo.ActiveSolar;
                int count=System.Math.Min(sol.BodyCount,WorldLabelPool);
                int placed=0;
                for(int i=0;i<count;i++)
                {
                    Vector3 wp=sol.GetBodyWorldPosition(i);
                    Vector3 sp=cam.WorldToScreenPoint(wp);
                    if(sp.z<=0f) { worldLabels[i].style.display=DisplayStyle.None; continue; }
                    Vector2 pp=RuntimePanelUtils.ScreenToPanel(panel,new Vector2(sp.x,Screen.height-sp.y));
                    Vector2 pos=PlaceNonOverlappingLabel(new Vector2(pp.x+8f,pp.y-18f),placed);
                    placedLabels[placed++]=pos;
                    var b=sol.GetBody(i);
                    worldLabels[i].text=b.NameText();
                    worldLabels[i].style.color=b.Id==sol.SelectedBodyId?Accent:Text;
                    worldLabels[i].style.left=pos.x;
                    worldLabels[i].style.top=pos.y;
                    worldLabels[i].style.display=DisplayStyle.Flex;
                }
                HideWorldLabels(count);
                return;
            }
            HideWorldLabels(0);
        }
        Vector2 PlaceNonOverlappingLabel(Vector2 pos,int placedCount)
        {
            for(int attempt=0;attempt<4;attempt++)
            {
                bool hit=false;
                for(int j=0;j<placedCount;j++)
                {
                    if(Mathf.Abs(pos.x-placedLabels[j].x)<92f&&Mathf.Abs(pos.y-placedLabels[j].y)<18f)
                    {
                        pos.y+=18f;
                        hit=true;
                        break;
                    }
                }
                if(!hit) break;
            }
            return pos;
        }
        void HideWorldLabels(int start)
        {
            for(int i=start;i<WorldLabelPool;i++) if(worldLabels[i]!=null) worldLabels[i].style.display=DisplayStyle.None;
        }
    }
}
