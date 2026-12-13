using System.Globalization;
using WorldSim.Bridge;

namespace WorldSim.UI
{
    /// <summary>Plain-language text for the world-status meter on the globe. Pure: numbers come from the caller.</summary>
    public static class PlanetStatusText
    {
        /// <summary>1,234 as "1.2K", 2,500,000 as "2.5M"; small counts stay whole.</summary>
        public static string Short(ulong n)
        {
            if (n >= 1_000_000) return (n / 1_000_000.0).ToString("0.#", CultureInfo.InvariantCulture) + "M";
            if (n >= 1_000) return (n / 1_000.0).ToString("0.#", CultureInfo.InvariantCulture) + "K";
            return n.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>Headline: the status word, upper case, and the day.</summary>
        public static string Meter(PlanetStatus s, ulong day) =>
            "WORLD " + s.StatusText.ToUpperInvariant() + " · Day " + day;

        /// <summary>The toll line: who is sick, who is dead, how far the world is from collapse.</summary>
        public static string Toll(PlanetStatus s, int infectedCities, int disasterCities, int spreadingCorridors)
        {
            string text = Short(s.TotalInfected) + " infected in " + infectedCities + (infectedCities == 1 ? " city" : " cities") + " · "
                + Short(s.TotalDead) + " dead (" + (s.DeadFraction * 100.0).ToString("0.000", CultureInfo.InvariantCulture) + "%)";
            if (disasterCities > 0) text += " · " + disasterCities + " disaster" + (disasterCities == 1 ? "" : "s");
            if (spreadingCorridors > 0) text += " · " + spreadingCorridors + " route" + (spreadingCorridors == 1 ? "" : "s") + " carrying it";
            return text;
        }

        /// <summary>Meter fill, 4 to 100: how close civilization is to collapse. A calm world still shows a sliver.</summary>
        public static float FillPercent(PlanetStatus s) =>
            s.WorldStatus >= 3 ? 100f : UnityEngine.Mathf.Clamp(s.CollapseProgress * 100f, 4f, 100f);
    }
}
