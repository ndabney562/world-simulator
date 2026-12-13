using System;
using System.Runtime.InteropServices;

namespace WorldSim.Bridge
{
    [StructLayout(LayoutKind.Sequential)]
    public struct PlanetSummary
    {
        public ulong Day;
        public long SimTimeUs;
        public ulong TotalPopulation;
        public int GlobalOrder;
        public uint GlobalGdpPerCapita;
        public int TempAnomalyMdegC;
        public uint ActivePandemics;
        public uint CityCount;
        public uint CorridorCount;
        public uint GoalsCompleted;
        public uint GoalsTotal;
        public ulong EventCount;
        public ulong StateHash;
    }

    [StructLayout(LayoutKind.Sequential)]
    public unsafe struct PlanetCity
    {
        public uint Id;
        public uint Climate;
        public double LatDeg;
        public double LonDeg;
        public ulong Population;
        public uint GdpPerCapitaUsd;
        public int OrderScore;
        public uint ClimateStress;
        public uint PandemicActive;
        public uint PlayableTile;
        public fixed byte RegionId[32];
        public fixed byte Name[32];

        public string RegionIdText()
        {
            fixed (byte* p = RegionId) return NativeRegion.DecodeUtf8(p, 32);
        }

        public string NameText()
        {
            fixed (byte* p = Name) return NativeRegion.DecodeUtf8(p, 32);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    public unsafe struct PlanetEvent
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

    /// <summary>World-status meter and outbreak totals (<c>WsPlanetStatus</c>).</summary>
    [StructLayout(LayoutKind.Sequential)]
    public struct PlanetStatus
    {
        public ulong TotalInfected;
        public ulong TotalDead;
        public ulong StartingPopulation;
        /// <summary>0 Stable, 1 Alert, 2 Crisis, 3 Collapse (latched).</summary>
        public uint WorldStatus;
        public uint ActiveDisasters;

        /// <summary>Deaths as a fraction of the starting population.</summary>
        public double DeadFraction => StartingPopulation == 0 ? 0.0 : (double)TotalDead / StartingPopulation;
        /// <summary>How close civilization is to collapse, 0 to 1 (collapse is 0.5% dead).</summary>
        public float CollapseProgress => (float)System.Math.Min(1.0, DeadFraction / PlanetStatusRules.CollapseDeadFraction);
        public string StatusText => WorldStatus switch { 0 => "Stable", 1 => "Alert", 2 => "Crisis", _ => "Collapse" };
    }

    public static class PlanetStatusRules
    {
        /// <summary>Mirrors <c>COLLAPSE_DEAD_BP</c> (50 basis points) in ws-sim.</summary>
        public const double CollapseDeadFraction = 0.005;
        public const uint DisasterKindAuto = 0;
        public const uint ApplyDisaster = 6;
    }

    /// <summary>Per-city outbreak and disaster state (<c>WsPlanetOutbreak</c>), same order as cities.</summary>
    [StructLayout(LayoutKind.Sequential)]
    public struct PlanetOutbreak
    {
        public uint Id;
        /// <summary>1 Earthquake, 2 Hurricane, 3 Wildfire, 4 Flood while unfolding, else 0.</summary>
        public uint DisasterKind;
        public ulong Infected;
        public ulong Dead;
        public uint DisasterDays;
        public uint ImmuneDays;
    }

    /// <summary>A trade corridor (<c>WsPlanetCorridor</c>): the road an outbreak travels.</summary>
    [StructLayout(LayoutKind.Sequential)]
    public struct PlanetCorridor
    {
        public uint FromCity;
        public uint ToCity;
        public uint DistanceKm;
        public uint TradeIndex;
    }

    internal static class NativePlanetMethods
    {
        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_status")]
        internal static extern uint Status(IntPtr handle, out PlanetStatus status);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_fill_outbreak")]
        internal static extern uint FillOutbreak(IntPtr handle, [Out] PlanetOutbreak[] rows, uint capacity, out uint written);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_fill_corridors")]
        internal static extern uint FillCorridors(IntPtr handle, [Out] PlanetCorridor[] rows, uint capacity, out uint written);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_create")]
        internal static extern uint Create(ulong seed, long startTimeUs, out IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_destroy")]
        internal static extern void Destroy(IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_step_days")]
        internal static extern uint StepDays(IntPtr handle, uint days);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_apply")]
        internal static extern uint Apply(IntPtr handle, uint kind, uint targetCity, int param, out ulong rootSeq);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_summary")]
        internal static extern uint Summary(IntPtr handle, out PlanetSummary summary);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_fill_cities")]
        internal static extern uint FillCities(IntPtr handle, [Out] PlanetCity[] cities, uint capacity, out uint written);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_planet_fill_events")]
        internal static extern uint FillEvents(IntPtr handle, ulong sinceSeq, [Out] PlanetEvent[] events, uint capacity, out uint written);
    }

    /// <summary>Managed wrapper around a native L4–L6 <c>WsPlanetHandle</c>.</summary>
    public sealed class NativePlanet : IDisposable
    {
        IntPtr handle;

        NativePlanet(IntPtr handle)
        {
            this.handle = handle;
        }

        public static NativePlanet Create(ulong seed, long startTimeUs = 0)
        {
            NativeWorld.RequireVersion(NativeMethods.Version());
            uint status = NativePlanetMethods.Create(seed, startTimeUs, out IntPtr h);
            if (status != 0 || h == IntPtr.Zero) throw new InvalidOperationException($"ws_planet_create failed with status {status}");
            return new NativePlanet(h);
        }

        public void StepDays(uint days)
        {
            EnsureOpen();
            uint status = NativePlanetMethods.StepDays(handle, days);
            if (status != 0) throw new InvalidOperationException($"ws_planet_step_days failed with status {status}");
        }

        public ulong Apply(uint kind, uint targetCity, int param)
        {
            EnsureOpen();
            uint status = NativePlanetMethods.Apply(handle, kind, targetCity, param, out ulong seq);
            if (status != 0) throw new InvalidOperationException($"ws_planet_apply failed with status {status}");
            return seq;
        }

        public PlanetSummary Summary()
        {
            EnsureOpen();
            uint status = NativePlanetMethods.Summary(handle, out var summary);
            if (status != 0) throw new InvalidOperationException($"ws_planet_summary failed with status {status}");
            return summary;
        }

        public PlanetStatus Status()
        {
            EnsureOpen();
            uint status = NativePlanetMethods.Status(handle, out var result);
            if (status != 0) throw new InvalidOperationException($"ws_planet_status failed with status {status}");
            return result;
        }

        public int FillOutbreak(PlanetOutbreak[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativePlanetMethods.FillOutbreak(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_planet_fill_outbreak failed with status {status}");
            return (int)written;
        }

        public int FillCorridors(PlanetCorridor[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativePlanetMethods.FillCorridors(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_planet_fill_corridors failed with status {status}");
            return (int)written;
        }

        public int FillCities(PlanetCity[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativePlanetMethods.FillCities(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_planet_fill_cities failed with status {status}");
            return (int)written;
        }

        public int FillEvents(ulong sinceSeq, PlanetEvent[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativePlanetMethods.FillEvents(handle, sinceSeq, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_planet_fill_events failed with status {status}");
            return (int)written;
        }

        void EnsureOpen()
        {
            if (handle == IntPtr.Zero) throw new ObjectDisposedException(nameof(NativePlanet));
        }

        public void Dispose()
        {
            if (handle != IntPtr.Zero)
            {
                NativePlanetMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
            GC.SuppressFinalize(this);
        }

        ~NativePlanet()
        {
            if (handle != IntPtr.Zero)
            {
                NativePlanetMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
        }
    }
}
