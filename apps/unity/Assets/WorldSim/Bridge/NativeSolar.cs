using System;
using System.Runtime.InteropServices;

namespace WorldSim.Bridge
{
    [StructLayout(LayoutKind.Sequential)]
    public struct SolarSummary
    {
        public ulong Day;
        public long SimTimeUs;
        public uint BodyCount;
        public int IrradiancePpm;
        public int EarthTempDeltaMdegC;
        public int EarthOrderDelta;
        public double SolarFluxWm2;
        public uint GeomagneticStormActive;
        public uint ThreatAlertActive;
        public ulong EventCount;
        public ulong StateHash;
    }

    [StructLayout(LayoutKind.Sequential)]
    public unsafe struct CelestialBody
    {
        public uint Id;
        public double SemiMajorAu;
        public double XAu;
        public double YAu;
        public double ZAu;
        public double DistanceSunAu;
        public double RadiusKm;
        public double OrbitalSpeedKms;
        public fixed byte Name[32];

        public string NameText()
        {
            fixed (byte* p = Name) return NativeRegion.DecodeUtf8(p, 32);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    public unsafe struct SolarEvent
    {
        public ulong Seq;
        public ulong Day;
        public ulong Subject;
        public ulong CauseSeq;
        public fixed byte Kind[32];
        public fixed byte Detail[96];

        public string KindText()
        {
            fixed (byte* p = Kind) return NativeRegion.DecodeUtf8(p, 32);
        }

        public string DetailText()
        {
            fixed (byte* p = Detail) return NativeRegion.DecodeUtf8(p, 96);
        }
    }

    internal static class NativeSolarMethods
    {
        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_create")]
        internal static extern uint Create(ulong seed, long startTimeUs, out IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_destroy")]
        internal static extern void Destroy(IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_step_days")]
        internal static extern uint StepDays(IntPtr handle, uint days);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_apply")]
        internal static extern uint Apply(IntPtr handle, uint kind, uint targetBody, int param, out ulong rootSeq);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_summary")]
        internal static extern uint Summary(IntPtr handle, out SolarSummary summary);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_fill_bodies")]
        internal static extern uint FillBodies(IntPtr handle, [Out] CelestialBody[] bodies, uint capacity, out uint written);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_solar_fill_events")]
        internal static extern uint FillEvents(IntPtr handle, ulong sinceSeq, [Out] SolarEvent[] events, uint capacity, out uint written);
    }

    /// <summary>Managed wrapper around a native Phase 5 <c>WsSolarHandle</c>.</summary>
    public sealed class NativeSolar : IDisposable
    {
        IntPtr handle;

        NativeSolar(IntPtr handle)
        {
            this.handle = handle;
        }

        public static NativeSolar Create(ulong seed, long startTimeUs = 0)
        {
            NativeWorld.RequireVersion(NativeMethods.Version());
            uint status = NativeSolarMethods.Create(seed, startTimeUs, out IntPtr h);
            if (status != 0 || h == IntPtr.Zero) throw new InvalidOperationException($"ws_solar_create failed with status {status}");
            return new NativeSolar(h);
        }

        public void StepDays(uint days)
        {
            EnsureOpen();
            uint status = NativeSolarMethods.StepDays(handle, days);
            if (status != 0) throw new InvalidOperationException($"ws_solar_step_days failed with status {status}");
        }

        public ulong Apply(uint kind, uint targetBody, int param)
        {
            EnsureOpen();
            uint status = NativeSolarMethods.Apply(handle, kind, targetBody, param, out ulong seq);
            if (status != 0) throw new InvalidOperationException($"ws_solar_apply failed with status {status}");
            return seq;
        }

        public SolarSummary Summary()
        {
            EnsureOpen();
            uint status = NativeSolarMethods.Summary(handle, out var summary);
            if (status != 0) throw new InvalidOperationException($"ws_solar_summary failed with status {status}");
            return summary;
        }

        public int FillBodies(CelestialBody[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativeSolarMethods.FillBodies(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_solar_fill_bodies failed with status {status}");
            return (int)written;
        }

        public int FillEvents(ulong sinceSeq, SolarEvent[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativeSolarMethods.FillEvents(handle, sinceSeq, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_solar_fill_events failed with status {status}");
            return (int)written;
        }

        void EnsureOpen()
        {
            if (handle == IntPtr.Zero) throw new ObjectDisposedException(nameof(NativeSolar));
        }

        public void Dispose()
        {
            if (handle != IntPtr.Zero)
            {
                NativeSolarMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
            GC.SuppressFinalize(this);
        }

        ~NativeSolar()
        {
            if (handle != IntPtr.Zero)
            {
                NativeSolarMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
        }
    }
}
