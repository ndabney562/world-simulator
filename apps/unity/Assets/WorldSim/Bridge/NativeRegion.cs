using System;
using System.Runtime.InteropServices;
using System.Text;

namespace WorldSim.Bridge
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RegionSummary
    {
        public ulong Tick;
        public long SimTimeUs;
        public uint TotalResidents;
        public uint L1Count;
        public uint L2Count;
        public uint InTransit;
        public uint SickCount;
        public int OrderScore;
        public uint StormActive;
        public ulong StateHash;
        public double OriginLatDeg;
        public double OriginLonDeg;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RegionAgent
    {
        public ulong Id;
        public float EastM;
        public float NorthM;
        public uint Lod;
        public uint Activity;
        public uint Health;
        public int Stability;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RegionBuilding
    {
        public ulong SourceId;
        public float EastM;
        public float NorthM;
        public float HeightM;
        public uint Occupancy;
        public uint UseKind;
        public uint ResidentialUnits;
    }

    internal static class NativeRegionMethods
    {
        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_create")]
        internal static extern uint Create(byte[] json, UIntPtr len, ulong seed, long startTimeUs, out IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_destroy")]
        internal static extern void Destroy(IntPtr handle);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_step")]
        internal static extern uint Step(IntPtr handle, uint ticks);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_set_camera")]
        internal static extern uint SetCamera(IntPtr handle, double eastM, double northM, double l1RadiusM);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_apply")]
        internal static extern uint Apply(IntPtr handle, uint kind, ulong targetBuilding, uint durationTicks, out ulong rootSeq);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_summary")]
        internal static extern uint Summary(IntPtr handle, out RegionSummary summary);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_fill_agents")]
        internal static extern uint FillAgents(IntPtr handle, [Out] RegionAgent[] agents, uint capacity, out uint written);

        [DllImport(NativeMethods.Library, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ws_region_fill_buildings")]
        internal static extern uint FillBuildings(IntPtr handle, [Out] RegionBuilding[] buildings, uint capacity, out uint written);
    }

    /// <summary>Managed wrapper around a native multi-block <c>WsRegionHandle</c>.</summary>
    public sealed class NativeRegion : IDisposable
    {
        IntPtr handle;

        NativeRegion(IntPtr handle)
        {
            this.handle = handle;
        }

        public static NativeRegion Create(string tileJson, ulong seed, long startTimeUs = 0)
        {
            if (string.IsNullOrEmpty(tileJson)) throw new ArgumentException("Region tile JSON must not be empty.");
            NativeWorld.RequireVersion(NativeMethods.Version());
            byte[] bytes = Encoding.UTF8.GetBytes(tileJson);
            uint status = NativeRegionMethods.Create(bytes, (UIntPtr)bytes.Length, seed, startTimeUs, out IntPtr h);
            if (status != 0 || h == IntPtr.Zero) throw new InvalidOperationException($"ws_region_create failed with status {status}");
            return new NativeRegion(h);
        }

        public void Step(uint ticks)
        {
            EnsureOpen();
            uint status = NativeRegionMethods.Step(handle, ticks);
            if (status != 0) throw new InvalidOperationException($"ws_region_step failed with status {status}");
        }

        public void SetCamera(double eastM, double northM, double l1RadiusM)
        {
            EnsureOpen();
            uint status = NativeRegionMethods.SetCamera(handle, eastM, northM, l1RadiusM);
            if (status != 0) throw new InvalidOperationException($"ws_region_set_camera failed with status {status}");
        }

        public ulong Apply(uint kind, ulong targetBuilding, uint durationTicks)
        {
            EnsureOpen();
            uint status = NativeRegionMethods.Apply(handle, kind, targetBuilding, durationTicks, out ulong seq);
            if (status != 0) throw new InvalidOperationException($"ws_region_apply failed with status {status}");
            return seq;
        }

        public RegionSummary Summary()
        {
            EnsureOpen();
            uint status = NativeRegionMethods.Summary(handle, out var summary);
            if (status != 0) throw new InvalidOperationException($"ws_region_summary failed with status {status}");
            return summary;
        }

        public int FillAgents(RegionAgent[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativeRegionMethods.FillAgents(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_region_fill_agents failed with status {status}");
            return (int)written;
        }

        public int FillBuildings(RegionBuilding[] buffer)
        {
            EnsureOpen();
            if (buffer == null || buffer.Length == 0) return 0;
            uint status = NativeRegionMethods.FillBuildings(handle, buffer, (uint)buffer.Length, out uint written);
            if (status != 0) throw new InvalidOperationException($"ws_region_fill_buildings failed with status {status}");
            return (int)written;
        }

        void EnsureOpen()
        {
            if (handle == IntPtr.Zero) throw new ObjectDisposedException(nameof(NativeRegion));
        }

        public void Dispose()
        {
            if (handle != IntPtr.Zero)
            {
                NativeRegionMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
            GC.SuppressFinalize(this);
        }

        ~NativeRegion()
        {
            if (handle != IntPtr.Zero)
            {
                NativeRegionMethods.Destroy(handle);
                handle = IntPtr.Zero;
            }
        }
    }
}
