Shader "WorldSim/EarthSurface"
{
    Properties
    {
        _MainTex ("Albedo", 2D) = "white" {}
        _SunDir ("Sun Direction", Vector) = (0.65, 0.35, -0.68, 0)
        _TimeSec ("Time", Float) = 0
        _HazardCount ("Hazard Count", Int) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" "Queue"="Geometry" }
        LOD 200

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode"="UniversalForward" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float2 uv         : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float3 normalWS    : TEXCOORD0;
                float3 posWS       : TEXCOORD1;
                float2 uv          : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);

            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float4 _SunDir;
                float _TimeSec;
                int _HazardCount;
            CBUFFER_END

            float4 _HazardPoints[16];

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                UNITY_SETUP_INSTANCE_ID(IN);
                UNITY_TRANSFER_INSTANCE_ID(IN, OUT);
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionHCS = posInputs.positionCS;
                OUT.posWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.uv = TRANSFORM_TEX(IN.uv, _MainTex);
                return OUT;
            }

            float Hash21(float2 p)
            {
                p = frac(p * float2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return frac(p.x * p.y);
            }

            half4 frag(Varyings IN) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                float3 N = normalize(IN.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(IN.posWS));
                float3 L = normalize(_SunDir.xyz);

                float3 albedo = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, IN.uv).rgb;
                float ocean = saturate((albedo.b - max(albedo.r, albedo.g)) * 4.5);

                float ndotl = dot(N, L);
                float dayMask = smoothstep(-0.14, 0.22, ndotl);
                float terminator = exp(-pow((ndotl + 0.02) * 5.5, 2.0));

                // Day diffuse + ocean specular glint
                float3 dayCol = albedo * (0.14 + 0.92 * saturate(ndotl));
                float3 H = normalize(L + V);
                float spec = pow(max(dot(N, H), 0.0), 42.0) * ocean * dayMask * 0.65;
                dayCol += float3(1.0, 0.96, 0.88) * spec;

                // Night side: deep ocean blue + procedural golden city clusters on land
                float2 cityCellA = floor(IN.uv * float2(180.0, 90.0));
                float2 cityCellB = floor(IN.uv * float2(420.0, 210.0));
                float cluster = smoothstep(0.74, 0.96, Hash21(cityCellA)) * smoothstep(0.62, 0.94, Hash21(cityCellB));
                float nightLights = cluster * (1.0 - ocean) * (1.0 - dayMask);
                float3 nightCol = albedo * float3(0.06, 0.08, 0.14) + float3(1.0, 0.72, 0.28) * nightLights * 1.45;

                float3 col = lerp(nightCol, dayCol, dayMask);
                col += float3(0.95, 0.38, 0.14) * terminator * 0.38;

                // Subtle atmospheric rim scattering
                float fresnel = pow(1.0 - saturate(dot(N, V)), 3.5);
                col += float3(0.24, 0.56, 0.98) * fresnel * (0.22 + 0.45 * dayMask);

                // Surface-projected Plague Inc. contagion & disaster heatmap
                for (int i = 0; i < 16; i++)
                {
                    if (i >= _HazardCount) break;
                    float3 hDir = normalize(_HazardPoints[i].xyz);
                    float sev = saturate(_HazardPoints[i].w);
                    float d = acos(clamp(dot(N, hDir), -1.0, 1.0));
                    float radius = 0.16 + 0.16 * sev;
                    float core = exp(-pow(d / max(0.03, radius * 0.45), 2.0));
                    float wave = smoothstep(0.03, 0.0, abs(d - frac(_TimeSec * 0.45 + i * 0.19) * radius * 1.4)) * (1.0 - saturate(d / (radius * 1.45)));
                    float heat = saturate(core * 0.85 + wave * 0.65);
                    float3 heatCol = lerp(float3(0.95, 0.22, 0.10), float3(1.0, 0.68, 0.18), core);
                    col = lerp(col, heatCol, heat * 0.78);
                    col += heatCol * (core * 0.45 + wave * 0.35);
                }

                return half4(col, 1.0);
            }
            ENDHLSL
        }
    }
}
