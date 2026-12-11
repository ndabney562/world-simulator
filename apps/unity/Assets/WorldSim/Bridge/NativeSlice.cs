using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using Unity.Collections;
using Unity.Collections.LowLevel.Unsafe;
using UnityEngine;

namespace WorldSim.Bridge
{
    [StructLayout(LayoutKind.Sequential)] internal struct NativeSliceConfig
    {
        internal uint Version, Size;
        internal ulong Seed;
        internal long Start;
        internal ulong Reserved;
    }
    [StructLayout(LayoutKind.Sequential)] internal struct NativeSliceOperation
    {
        internal uint Version, Size, Tag, Reserved;
        internal ulong A, B, C, D, E, F;
    }
    internal sealed class SliceHandle : SafeHandleZeroOrMinusOneIsInvalid
    {
        internal SliceHandle(IntPtr pointer) : base(true) { SetHandle(pointer); }
        protected override bool ReleaseHandle() { NativeSliceMethods.Destroy(handle); return true; }
    }
    internal static class NativeSliceMethods
    {
        const string Library = NativeMethods.Library;
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_create")]
        internal static extern IntPtr Create(in NativeSliceConfig config);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_destroy")]
        internal static extern void Destroy(IntPtr handle);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_apply")]
        internal static extern uint Apply(SliceHandle handle,in NativeSliceOperation operation);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_fill_geometry")]
        internal static extern uint Geometry(SliceHandle handle,IntPtr buffer,UIntPtr capacity,out UIntPtr written);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_fill_snapshot")]
        internal static extern uint Fill(SliceHandle handle,IntPtr buffer,UIntPtr capacity,out UIntPtr written);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_get_calendar_sky")]
        internal static extern uint Sky(SliceHandle handle,ref CalendarSky sky);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_inspect")]
        internal static extern uint Inspect(SliceHandle handle,ulong id,IntPtr buffer,UIntPtr capacity,out UIntPtr written);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_consequences")]
        internal static extern uint Consequences(SliceHandle handle,ulong root,IntPtr buffer,UIntPtr capacity,out UIntPtr written);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_last_root")]
        internal static extern uint LastRoot(SliceHandle handle,out ulong root);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_god")]
        internal static extern uint God(SliceHandle handle,IntPtr output);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_save")]
        internal static extern uint Save(SliceHandle handle,byte[] path);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_save_background")]
        internal static extern uint SaveBackground(SliceHandle handle,byte[] path);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_save_status")]
        internal static extern uint SaveStatus(SliceHandle handle);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_load")]
        internal static extern IntPtr Load(byte[] path);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl, EntryPoint="ws_slice_last_error")]
        internal static extern UIntPtr Error(IntPtr handle,byte[] bytes,UIntPtr capacity);
    }
    /// <summary>Windowed actual native apply costs; includes host operations and controls.</summary>
    public struct SliceAdvanceStats
    {
        public double ApplyTotalMs, MaxApplyMs;
        public ulong CommittedTicks;
        public int Calls;
        public double MeanPerStepMs => CommittedTicks==0 ? 0 : ApplyTotalMs/CommittedTicks;
    }

    /// <summary>One serialized real-slice handle, immutable geometry and persistent bounded snapshot storage.</summary>
    public sealed class NativeSlice : IDisposable
    {
        readonly object gate=new object();
        SliceHandle handle;
        NativeArray<byte> bytes;
        NativeArray<byte> inspectionBytes;
        bool disposed;
        long applyTicks,maxApplyTicks;
        int applyCalls;
        ulong lastStatisticsTick;
        ulong[] residentIds;
        bool rosterCaptured;
        public SliceGeometry Geometry { get; private set; }
        public int Population { get; private set; }
        public const uint SaveInProgress = 8;
        static byte[] Utf8Path(string path)
        {
            if(string.IsNullOrEmpty(path)) throw new ArgumentException("Save/load path cannot be empty.", nameof(path));
            return System.Text.Encoding.UTF8.GetBytes(path + "\0");
        }
        public NativeSlice(ulong seed,long startMicroseconds)
        {
            NativeWorld.RequireVersion(NativeMethods.Version()); // Before any new symbol call.
            var config=new NativeSliceConfig {Version=NativeWorld.AbiVersion,Size=32,Seed=seed,Start=startMicroseconds};
            IntPtr pointer=NativeSliceMethods.Create(in config);
            if(pointer==IntPtr.Zero) throw new InvalidOperationException(ReadError(IntPtr.Zero));
            Initialize(pointer);
        }
        NativeSlice(IntPtr pointer)
        {
            Initialize(pointer);
        }
        public static NativeSlice Load(string path)
        {
            NativeWorld.RequireVersion(NativeMethods.Version());
            IntPtr pointer=NativeSliceMethods.Load(Utf8Path(path));
            if(pointer==IntPtr.Zero) throw new InvalidOperationException(ReadError(IntPtr.Zero));
            return new NativeSlice(pointer);
        }
        void Initialize(IntPtr pointer)
        {
            handle=new SliceHandle(pointer);
            try
            {
                UIntPtr required;
                uint status=NativeSliceMethods.Geometry(handle,IntPtr.Zero,UIntPtr.Zero,out required);
                if(status!=3) Check(status);
                ulong length=required.ToUInt64();
                if(length<96 || length>96UL+256*48UL+32768*24UL+131072*4UL) throw new InvalidOperationException("Invalid native geometry capacity.");
                using(var temporary=new NativeArray<byte>((int)length,Allocator.Temp))
                {
                    unsafe
                    {
                        Check(NativeSliceMethods.Geometry(handle,(IntPtr)NativeArrayUnsafeUtility.GetUnsafePtr(temporary),(UIntPtr)temporary.Length,out required));
                    }
                    if(required.ToUInt64()!=(ulong)temporary.Length) throw new InvalidOperationException("Unstable native geometry size.");
                    Geometry=SliceDecoder.DecodeGeometry(temporary,temporary.Length);
                }
                status=NativeSliceMethods.Fill(handle,IntPtr.Zero,UIntPtr.Zero,out required);
                if(status!=3) Check(status);
                length=required.ToUInt64();
                ulong headerAndBuildings=128UL+(ulong)SliceFrame.BuildingCount*48UL;
                ulong maxDynamic=headerAndBuildings+(ulong)SliceFrame.MaxPopulation*48UL;
                if(length<headerAndBuildings || length>maxDynamic || (length-headerAndBuildings)%48!=0) throw new InvalidOperationException("Invalid native dynamic capacity.");
                Population=(int)((length-headerAndBuildings)/48);
                if(Population<36 || Population>SliceFrame.MaxPopulation) throw new InvalidOperationException("Invalid native cohort.");
                bytes=new NativeArray<byte>((int)length,Allocator.Persistent);
                residentIds=new ulong[Population];
                inspectionBytes=new NativeArray<byte>(8192,Allocator.Persistent);
            }
            catch
            {
                if(bytes.IsCreated) bytes.Dispose();if(inspectionBytes.IsCreated) inspectionBytes.Dispose();handle.Dispose();throw;
            }
        }
        static string ReadError(IntPtr pointer)
        {
            var buffer=new byte[256];NativeSliceMethods.Error(pointer,buffer,(UIntPtr)buffer.Length);
            int end=Array.IndexOf(buffer,(byte)0);
            return System.Text.Encoding.UTF8.GetString(buffer,0,end<0?buffer.Length:end);
        }
        void Check(uint status)
        {
            if(status!=0) throw new InvalidOperationException($"Native slice status{status}: {ReadError(handle.DangerousGetHandle())}");
        }
        void RequireLive() { if(disposed) throw new ObjectDisposedException(nameof(NativeSlice)); }
        static NativeSliceOperation Operation(uint tag) => new NativeSliceOperation {Version=NativeWorld.AbiVersion,Size=64,Tag=tag};
        void Apply(in NativeSliceOperation operation)
        {
            long before=Stopwatch.GetTimestamp();uint status=NativeSliceMethods.Apply(handle,in operation);
            long elapsed=Stopwatch.GetTimestamp()-before;applyTicks+=elapsed;maxApplyTicks=Math.Max(maxApplyTicks,elapsed);applyCalls++;
            Check(status);
        }
        public void Steps(uint count)
        {
            if(count>100) throw new ArgumentOutOfRangeException(nameof(count));
            lock(gate) {RequireLive();var operation=Operation(1);operation.A=count;Apply(in operation);}
        }
        public void SetScale(uint scale)
        {
            if(scale!=0&&scale!=1&&scale!=10&&scale!=100) throw new ArgumentOutOfRangeException(nameof(scale));
            lock(gate) {RequireLive();var operation=Operation(2);operation.A=scale;Apply(in operation);}
        }
        /// <summary>Core owns cap/drop/remainder and scale; the host sends only elapsed microseconds.</summary>
        public void HostElapsed(ulong microseconds)
        {
            lock(gate) {RequireLive();var operation=Operation(3);operation.A=microseconds;Apply(in operation);}
        }
        static ulong Bits(double value) => unchecked((ulong)BitConverter.DoubleToInt64Bits(value));
        /// <summary>One coarse Unity-space camera request. Core owns normalization and simulation detail.</summary>
        public void SetCamera(Vector3 target,double radiusMetres)
        {
            lock(gate)
            {
                RequireLive();var operation=Operation(4);operation.A=Bits(target.x);operation.B=Bits(target.z);operation.C=Bits(target.y);operation.D=Bits(radiusMetres);Apply(in operation);
            }
        }
        CalendarSky ReadSky()
        {
            var sky=new CalendarSky {Version=NativeWorld.AbiVersion,Size=160};
            Check(NativeSliceMethods.Sky(handle,ref sky));sky.Validate();return sky;
        }
        /// <summary>Pure diagnostic query; does not tick, flush or update the published frame.</summary>
        public CalendarSky GetCalendarSky() {lock(gate) {RequireLive();return ReadSky();}}
        /// <summary>Fill and sky query share one gate; all coherence checks precede managed publication.</summary>
        public unsafe ulong Fill(SliceFrame destination,out SliceAdvanceStats stats)
        {
            lock(gate)
            {
                RequireLive();UIntPtr written;
                Check(NativeSliceMethods.Fill(handle,(IntPtr)NativeArrayUnsafeUtility.GetUnsafePtr(bytes),(UIntPtr)bytes.Length,out written));
                ulong size=written.ToUInt64();if(size!=(ulong)bytes.Length || SliceDecoder.U32(bytes,48)!=(uint)Population || SliceDecoder.U32(bytes,52)!=(uint)Population) throw new InvalidOperationException("Native slice cohort/length changed.");
                var sky=ReadSky();
                if(sky.Tick!=SliceDecoder.U64(bytes,8)||sky.SimTimeMicroseconds!=unchecked((long)SliceDecoder.U64(bytes,16))||
                    sky.StateHash!=SliceDecoder.U64(bytes,24)||sky.ScaleTag!=SliceDecoder.U32(bytes,44)||sky.SiteDatasetVersion!=SliceDecoder.U64(bytes,32)||sky.Tick<lastStatisticsTick)
                    throw new InvalidOperationException("Incoherent native slice/sky pair.");
                if(rosterCaptured) for(int i=0;i<Population;i++)
                    if(SliceDecoder.U64(bytes,128+i*48)!=residentIds[i]) throw new InvalidOperationException("Native slice identity roster changed.");
                ulong tick=SliceDecoder.DecodeSnapshot(bytes,(int)size,Geometry,destination);
                if(!rosterCaptured) {for(int i=0;i<Population;i++) residentIds[i]=destination.Residents[i].Id;rosterCaptured=true;}
                destination.Sky=sky;
                double milliseconds=1000.0/Stopwatch.Frequency;
                stats=new SliceAdvanceStats {ApplyTotalMs=applyTicks*milliseconds,MaxApplyMs=maxApplyTicks*milliseconds,CommittedTicks=tick-lastStatisticsTick,Calls=applyCalls};
                applyTicks=0;maxApplyTicks=0;applyCalls=0;lastStatisticsTick=tick;
                return tick;
            }
        }
        /// <summary>One tap sample; no render-loop polling. Publish only a wholly validated native record.</summary>
        public unsafe SliceInspection Inspect(ulong id)
        {
            lock(gate)
            {
                RequireLive();
                Check(NativeSliceMethods.Inspect(handle,id,(IntPtr)NativeArrayUnsafeUtility.GetUnsafePtr(inspectionBytes),(UIntPtr)inspectionBytes.Length,out var written));
                ulong size=written.ToUInt64();if(size>8192) throw new InvalidOperationException("Oversized inspection.");
                var record=InspectionDecoder.Decode(inspectionBytes,(int)size,Geometry,id);
                var sky=ReadSky();
                if(record.Tick!=sky.Tick||record.Time!=sky.SimTimeMicroseconds||record.StateHash!=sky.StateHash||record.Dataset!=sky.SiteDatasetVersion||record.Scale!=sky.ScaleTag)
                    throw new InvalidOperationException("Incoherent inspection/sky pair.");
                record.Sky=sky;return record;
            }
        }
        ulong ReadLastRoot() {Check(NativeSliceMethods.LastRoot(handle,out ulong root));return root;}
        /// <summary>Applies one intervention (operation tags5–8). A semantic rejection throws
        /// through the shared apply check; the root is read from the core, never probed.</summary>
        ulong Intervene(in NativeSliceOperation operation)
        {
            ulong before=ReadLastRoot();Apply(in operation);ulong root=ReadLastRoot();
            if(root==0||root<=before) throw new InvalidOperationException("Missing intervention root.");
            return root;
        }
        unsafe SliceConsequences ReadConsequences(ulong root)
        {
            Check(NativeSliceMethods.Consequences(handle,root,(IntPtr)NativeArrayUnsafeUtility.GetUnsafePtr(inspectionBytes),(UIntPtr)inspectionBytes.Length,out var written));
            ulong size=written.ToUInt64();if(size>8192) throw new InvalidOperationException("Oversized consequences.");
            return ConsequencesDecoder.Decode(inspectionBytes,(int)size,Geometry,root);
        }
        /// <summary>Apply (root zero) or refresh a bounded consequence group under one native gate.</summary>
        public SliceIllnessSample Illness(ulong id,ulong root=0,uint severity=5,ulong durationMicroseconds=7200000000)
        {
            lock(gate)
            {
                RequireLive();
                if(root==0) {var op=Operation(5);op.A=id;op.B=severity;op.C=durationMicroseconds;root=Intervene(in op);}
                var record=Inspect(id);
                if(record.Kind!=1) throw new ArgumentException("Illness requires a resident.");
                var consequences=ReadConsequences(root);
                if(consequences.RootTag!=13||consequences.Subject!=id||consequences.Tick!=record.Tick||consequences.Time!=record.Time||consequences.StateHash!=record.StateHash||consequences.Dataset!=record.Dataset)
                    throw new InvalidOperationException("Incoherent inspection/consequences pair.");
                return new SliceIllnessSample {Inspection=record,Consequences=consequences};
            }
        }
        /// <summary>ADR0038 §2: cure an ill resident or relieve a healthy one's needs. Returns the root.</summary>
        public ulong Bless(ulong id)
        {
            lock(gate) {RequireLive();var op=Operation(6);op.A=id;return Intervene(in op);}
        }
        /// <summary>ADR0038 §3: one block-wide storm, grid-aligned, one tick through one hour. Returns the root.</summary>
        public ulong Storm(ulong durationUs)
        {
            lock(gate) {RequireLive();var op=Operation(7);op.A=durationUs;return Intervene(in op);}
        }
        /// <summary>ADR0038 §4: call up to seven neighbours to a featured building. Returns the root.</summary>
        public ulong Gather(ulong buildingId,ulong durationUs)
        {
            lock(gate) {RequireLive();var op=Operation(8);op.A=buildingId;op.B=durationUs;return Intervene(in op);}
        }
        /// <summary>Whisper Inspire (positive=true) or Dread (positive=false) to a resident. Returns the root.</summary>
        public ulong Whisper(ulong id,bool positive)
        {
            lock(gate) {RequireLive();var op=Operation(9);op.A=id;op.B=positive?1UL:0UL;return Intervene(in op);}
        }
        /// <summary>Root-only consequence read for any root, paired with the sky under one gate; never applies.</summary>
        public SliceConsequences Consequences(ulong root)
        {
            lock(gate)
            {
                RequireLive();
                var consequences=ReadConsequences(root);var sky=ReadSky();
                if(consequences.Tick!=sky.Tick||consequences.Time!=sky.SimTimeMicroseconds||consequences.StateHash!=sky.StateHash||consequences.Dataset!=sky.SiteDatasetVersion)
                    throw new InvalidOperationException("Incoherent consequences/sky pair.");
                return consequences;
            }
        }
        /// <summary>ADR0039 §5: faith and the day's goals; pure read under the shared gate, validated before publication.</summary>
        public unsafe SliceGod God()
        {
            lock(gate)
            {
                RequireLive();
                using(var output=new NativeArray<byte>(SliceGodDecoder.Size,Allocator.Temp,NativeArrayOptions.ClearMemory))
                {
                    var pointer=(IntPtr)NativeArrayUnsafeUtility.GetUnsafePtr(output);
                    // The core checks struct_size on input.
                    Marshal.WriteInt32(pointer,0,SliceGodDecoder.Size);
                    Check(NativeSliceMethods.God(handle,pointer));
                    return SliceGodDecoder.Decode(output);
                }
            }
        }
        public void Save(string path)
        {
            lock(gate)
            {
                RequireLive();
                Check(NativeSliceMethods.Save(handle,Utf8Path(path)));
            }
        }
        public void SaveBackground(string path)
        {
            lock(gate)
            {
                RequireLive();
                Check(NativeSliceMethods.SaveBackground(handle,Utf8Path(path)));
            }
        }
        public uint SaveStatus()
        {
            lock(gate)
            {
                RequireLive();
                return NativeSliceMethods.SaveStatus(handle);
            }
        }
        public void Dispose()
        {
            lock(gate)
            {
                if(disposed) return;disposed=true;
                try {handle.Dispose();} finally {if(bytes.IsCreated) bytes.Dispose();if(inspectionBytes.IsCreated) inspectionBytes.Dispose();}
            }
        }
    }
}
