using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace WorldSim.Rendering
{
    /// <summary>
    /// Procedural textures, orbital/Saturn ring meshes, starfield transforms, and space materials
    /// so every scale (Street, Earth Globe, Solar System) looks rich and cohesive without external asset bundles.
    /// </summary>
    public static class ProceduralSpaceVisuals
    {
        struct ContinentBlob
        {
            public float Lat, Lon, Rx, Ry, Biome;
            public ContinentBlob(float lat, float lon, float rx, float ry, float biome)
            {
                Lat = lat; Lon = lon; Rx = rx; Ry = ry; Biome = biome;
            }
        }

        static readonly ContinentBlob[] Continents =
        {
            // North America
            new ContinentBlob(48f, -104f, 22f, 34f, 0.2f),
            new ContinentBlob(36f, -95f, 16f, 24f, 0.25f),
            new ContinentBlob(22f, -102f, 10f, 9f, 0.55f),
            new ContinentBlob(62f, -118f, 12f, 28f, 0.1f),
            // Greenland
            new ContinentBlob(73f, -42f, 11f, 18f, 0.9f),
            // South America
            new ContinentBlob(-6f, -60f, 16f, 18f, 0.0f),
            new ContinentBlob(-24f, -60f, 16f, 12f, 0.3f),
            new ContinentBlob(-42f, -68f, 12f, 6f, 0.35f),
            // Europe
            new ContinentBlob(50f, 12f, 12f, 22f, 0.25f),
            new ContinentBlob(55f, 40f, 12f, 26f, 0.2f),
            new ContinentBlob(62f, 16f, 9f, 12f, 0.15f),
            // Africa
            new ContinentBlob(20f, 12f, 14f, 24f, 0.75f),
            new ContinentBlob(4f, 22f, 15f, 18f, 0.05f),
            new ContinentBlob(-18f, 24f, 14f, 12f, 0.45f),
            // Asia
            new ContinentBlob(56f, 88f, 16f, 48f, 0.2f),
            new ContinentBlob(36f, 104f, 18f, 26f, 0.35f),
            new ContinentBlob(28f, 46f, 11f, 16f, 0.8f),
            new ContinentBlob(20f, 78f, 13f, 10f, 0.15f),
            new ContinentBlob(12f, 105f, 10f, 10f, 0.0f),
            new ContinentBlob(36f, 139f, 6f, 4f, 0.2f),
            // Australia
            new ContinentBlob(-25f, 134f, 12f, 19f, 0.7f),
            // Antarctica
            new ContinentBlob(-82f, 0f, 12f, 180f, 0.95f),
        };

        public static Texture2D TryLoadOfflineTexture(string name)
            => Resources.Load<Texture2D>($"WorldSimTextures/{name}");

        public static Texture2D LoadOrCreateEarthTexture()
            => TryLoadOfflineTexture("earth_2k") ?? CreateEarthTexture();

        public static Texture2D LoadOrCreateJupiterTexture()
            => TryLoadOfflineTexture("jupiter_1k") ?? CreateJupiterTexture();

        public static Texture2D LoadOrCreateMarsTexture()
            => TryLoadOfflineTexture("mars_1k") ?? CreateMarsTexture();

        public static Texture2D LoadOrCreateMoonTexture()
            => TryLoadOfflineTexture("moon_1k") ?? CreateMoonTexture();

        public static Texture2D LoadOrCreateVenusTexture()
            => TryLoadOfflineTexture("venus_1k") ?? CreateVenusTexture();

        public static Texture2D LoadOrCreateSaturnTexture()
            => TryLoadOfflineTexture("saturn_1k") ?? CreateVenusTexture();

        public static Texture2D LoadOrCreateNeptuneTexture()
            => TryLoadOfflineTexture("neptune_1k") ?? CreateNeptuneTexture();

        public static Texture2D LoadOrCreateFacadeTexture(bool commercial, Func<Texture2D> fallback)
            => TryLoadOfflineTexture(commercial ? "facade_commercial_2k" : "facade_brownstone_2k") ?? fallback();

        public static Texture2D CreateEarthTexture()
        {
            const int w = 1024, h = 512;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralEarth",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color deepOcean = new Color(0.04f, 0.12f, 0.30f);
            Color shallowOcean = new Color(0.09f, 0.34f, 0.50f);
            Color forest = new Color(0.15f, 0.42f, 0.19f);
            Color temperate = new Color(0.28f, 0.49f, 0.24f);
            Color desert = new Color(0.73f, 0.61f, 0.40f);
            Color mountain = new Color(0.56f, 0.54f, 0.50f);
            Color ice = new Color(0.91f, 0.95f, 0.98f);

            for (int y = 0; y < h; y++)
            {
                float lat = (y / (float)(h - 1) - 0.5f) * 180f;
                float absLat = Mathf.Abs(lat);
                for (int x = 0; x < w; x++)
                {
                    float lon = (x / (float)w - 0.5f) * 360f;
                    float landScore = 0f;
                    float biome = 0.25f;
                    float wobble = Mathf.Sin(lat * 0.22f + lon * 0.13f) * 0.13f
                        + Mathf.Cos(lon * 0.19f - lat * 0.11f) * 0.10f
                        + Mathf.Sin(lat * 0.47f - lon * 0.31f) * 0.06f
                        + Mathf.Cos(lon * 0.79f + lat * 0.61f) * 0.035f;

                    for (int i = 0; i < Continents.Length; i++)
                    {
                        var c = Continents[i];
                        float dLat = (lat - c.Lat) / c.Rx;
                        float dLon = Mathf.DeltaAngle(lon, c.Lon) / c.Ry;
                        float d2 = dLat * dLat + dLon * dLon;
                        if (d2 < 1.35f)
                        {
                            float s = 1.0f - d2 + wobble;
                            if (s > landScore) { landScore = s; biome = c.Biome; }
                        }
                    }

                    Color col;
                    if (absLat > 78f || (biome > 0.85f && landScore > 0.1f))
                    {
                        col = ice;
                    }
                    else if (landScore > 0.15f)
                    {
                        col = biome < 0.2f ? Color.Lerp(forest, temperate, biome * 5f)
                            : biome < 0.6f ? Color.Lerp(temperate, desert, (biome - 0.2f) * 2.5f)
                            : desert;
                        if (landScore > 0.78f)
                        {
                            col = Color.Lerp(col, mountain, Mathf.Clamp01((landScore - 0.78f) * 3.0f));
                        }
                        float shade = 0.88f + 0.20f * Mathf.Clamp01(landScore);
                        col *= shade;
                    }
                    else
                    {
                        float coastal = Mathf.Clamp01((landScore + 0.22f) * 2.7f);
                        col = Color.Lerp(deepOcean, shallowOcean, coastal);
                    }

                    float cloud = Mathf.Sin(lon * 0.08f + lat * 0.17f) * Mathf.Cos(lat * 0.25f - lon * 0.05f)
                        + 0.32f * Mathf.Sin(lon * 0.21f - lat * 0.29f);
                    if (cloud > 0.64f)
                    {
                        col = Color.Lerp(col, Color.white, Mathf.Clamp01((cloud - 0.64f) * 1.35f));
                    }
                    col.a = 1f;
                    pixels[y * w + x] = col;
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Texture2D CreateJupiterTexture()
        {
            const int w = 128, h = 64;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralJupiter",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color a = new Color(0.84f, 0.72f, 0.56f);
            Color b = new Color(0.65f, 0.42f, 0.28f);
            for (int y = 0; y < h; y++)
            {
                float t = 0.5f + 0.5f * Mathf.Sin(y * 0.45f);
                Color32 c = Color.Lerp(a, b, t);
                for (int x = 0; x < w; x++) pixels[y * w + x] = c;
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Texture2D CreateMarsTexture()
        {
            const int w = 128, h = 64;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralMars",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color rust = new Color(0.78f, 0.36f, 0.21f);
            Color basalt = new Color(0.45f, 0.24f, 0.16f);
            Color ice = new Color(0.92f, 0.90f, 0.88f);
            for (int y = 0; y < h; y++)
            {
                float lat = (y / (float)(h - 1) - 0.5f) * 180f;
                for (int x = 0; x < w; x++)
                {
                    float lon = (x / (float)w - 0.5f) * 360f;
                    if (Mathf.Abs(lat) > 79f) { pixels[y * w + x] = ice; continue; }
                    float t = 0.5f + 0.5f * Mathf.Sin(lon * 0.07f + lat * 0.11f) * Mathf.Cos(lat * 0.15f - lon * 0.05f);
                    pixels[y * w + x] = Color.Lerp(basalt, rust, t);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Texture2D CreateMoonTexture()
        {
            const int w = 128, h = 64;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralMoon",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color highland = new Color(0.80f, 0.81f, 0.82f);
            Color maria = new Color(0.48f, 0.50f, 0.53f);
            for (int y = 0; y < h; y++)
            {
                float lat = (y / (float)(h - 1) - 0.5f) * 180f;
                for (int x = 0; x < w; x++)
                {
                    float lon = (x / (float)w - 0.5f) * 360f;
                    float m = 0.5f + 0.5f * Mathf.Sin(lon * 0.09f + lat * 0.13f) + 0.2f * Mathf.Cos(lon * 0.34f - lat * 0.28f);
                    pixels[y * w + x] = Color.Lerp(maria, highland, Mathf.Clamp01(m));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Texture2D CreateVenusTexture()
        {
            const int w = 128, h = 64;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralVenus",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color cream = new Color(0.94f, 0.86f, 0.64f);
            Color amber = new Color(0.78f, 0.63f, 0.38f);
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    float t = 0.5f + 0.5f * Mathf.Sin(y * 0.35f + Mathf.Sin(x * 0.1f) * 0.6f);
                    pixels[y * w + x] = Color.Lerp(amber, cream, t);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Texture2D CreateNeptuneTexture()
        {
            const int w = 128, h = 64;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "ProceduralNeptune",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };
            var pixels = new Color32[w * h];
            Color deep = new Color(0.18f, 0.34f, 0.82f);
            Color band = new Color(0.34f, 0.58f, 0.96f);
            for (int y = 0; y < h; y++)
            {
                float t = 0.5f + 0.5f * Mathf.Sin(y * 0.4f);
                for (int x = 0; x < w; x++)
                {
                    float spot = ((x - 42) * (x - 42) + (y - 26) * (y - 26)) < 36 ? 0.45f : 1f;
                    pixels[y * w + x] = Color.Lerp(deep, band, t) * spot;
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public static Mesh CreateRingMesh(float innerRadius, float outerRadius, int segments = 64)
        {
            var mesh = new Mesh { name = $"Ring_{innerRadius:F2}_{outerRadius:F2}" };
            int vCount = (segments + 1) * 4;
            var verts = new Vector3[vCount];
            var norms = new Vector3[vCount];
            var tris = new int[segments * 12];

            for (int i = 0; i <= segments; i++)
            {
                float ang = (i / (float)segments) * Mathf.PI * 2f;
                float cos = Mathf.Cos(ang), sin = Mathf.Sin(ang);
                int topBase = i * 2;
                int botBase = (segments + 1) * 2 + i * 2;
                verts[topBase] = new Vector3(cos * innerRadius, 0f, sin * innerRadius);
                verts[topBase + 1] = new Vector3(cos * outerRadius, 0f, sin * outerRadius);
                norms[topBase] = norms[topBase + 1] = Vector3.up;

                verts[botBase] = verts[topBase];
                verts[botBase + 1] = verts[topBase + 1];
                norms[botBase] = norms[botBase + 1] = Vector3.down;
            }
            int ti = 0;
            for (int i = 0; i < segments; i++)
            {
                int a = i * 2, b = a + 1, c = a + 2, d = a + 3;
                tris[ti++] = a; tris[ti++] = c; tris[ti++] = b;
                tris[ti++] = b; tris[ti++] = c; tris[ti++] = d;

                int ba = (segments + 1) * 2 + i * 2, bb = ba + 1, bc = ba + 2, bd = ba + 3;
                tris[ti++] = ba; tris[ti++] = bb; tris[ti++] = bc;
                tris[ti++] = bb; tris[ti++] = bd; tris[ti++] = bc;
            }
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateUvSphereMesh(int lonSegments = 32, int latSegments = 20, float radius = 0.5f)
        {
            var mesh = new Mesh { name = "ProceduralUvSphere" };
            int vCount = (lonSegments + 1) * (latSegments + 1);
            var verts = new Vector3[vCount];
            var norms = new Vector3[vCount];
            var uvs = new Vector2[vCount];
            var tris = new int[lonSegments * latSegments * 6];

            int vi = 0;
            for (int lat = 0; lat <= latSegments; lat++)
            {
                float v = lat / (float)latSegments;
                float phi = (v - 0.5f) * Mathf.PI;
                float cosPhi = Mathf.Cos(phi);
                float sinPhi = Mathf.Sin(phi);
                for (int lon = 0; lon <= lonSegments; lon++)
                {
                    float u = lon / (float)lonSegments;
                    float theta = u * Mathf.PI * 2f;
                    Vector3 n = new Vector3(cosPhi * Mathf.Cos(theta), sinPhi, cosPhi * Mathf.Sin(theta));
                    norms[vi] = n;
                    verts[vi] = n * radius;
                    uvs[vi] = new Vector2(u, v);
                    vi++;
                }
            }

            int ti = 0;
            int stride = lonSegments + 1;
            for (int lat = 0; lat < latSegments; lat++)
            {
                for (int lon = 0; lon < lonSegments; lon++)
                {
                    int a = lat * stride + lon;
                    int b = a + 1;
                    int c = a + stride;
                    int d = c + 1;
                    tris[ti++] = a; tris[ti++] = c; tris[ti++] = b;
                    tris[ti++] = b; tris[ti++] = c; tris[ti++] = d;
                }
            }

            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.uv = uvs;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Matrix4x4[] CreateStarfieldMatrices(int count = 280, float radius = 950f, int seed = 71449)
        {
            var matrices = new Matrix4x4[count];
            var rng = new System.Random(seed);
            for (int i = 0; i < count; i++)
            {
                float u = (float)rng.NextDouble() * 2f - 1f;
                float phi = (float)rng.NextDouble() * Mathf.PI * 2f;
                float s = Mathf.Sqrt(Mathf.Max(0f, 1f - u * u));
                Vector3 pos = new Vector3(s * Mathf.Cos(phi), u, s * Mathf.Sin(phi)) * radius;
                float sz = 1.1f + (float)rng.NextDouble() * 1.6f;
                matrices[i] = Matrix4x4.TRS(pos, Quaternion.identity, Vector3.one * sz);
            }
            return matrices;
        }

        public static Material CreateUnlitMaterial(string name, Color color, bool instanced = true)
        {
            Shader shader = Shader.Find("Universal Render Pipeline/Unlit");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) throw new InvalidOperationException("Missing URP shader for " + name);
            return new Material(shader) { name = name, color = color, enableInstancing = instanced };
        }

        public static Material CreateTransparentUnlitMaterial(string name, Color color, bool instanced = true)
        {
            var mat = CreateUnlitMaterial(name, color, instanced);
            mat.SetFloat("_Surface", 1f);
            mat.SetFloat("_Blend", 0f);
            mat.SetInt("_SrcBlend", (int)BlendMode.SrcAlpha);
            mat.SetInt("_DstBlend", (int)BlendMode.OneMinusSrcAlpha);
            mat.SetInt("_ZWrite", 0);
            mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            mat.renderQueue = (int)RenderQueue.Transparent;
            return mat;
        }
    }
}
