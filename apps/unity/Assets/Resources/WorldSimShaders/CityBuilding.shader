Shader "WorldSim/CityBuilding"
{
    Properties
    {
        [MainColor] _BaseColor ("Base Color", Color) = (0.72, 0.68, 0.64, 1)
        [MainTexture] _BaseMap ("Base Map", 2D) = "white" {}
        _EmissionColor ("Emission Color", Color) = (0, 0, 0, 1)
        _SunDir ("Sun Direction", Vector) = (0.5, 0.7, -0.5, 0)
        _NightFactor ("Night Factor", Float) = 0
        _WindowScale ("Window Scale", Float) = 1.0
        _Smoothness ("Smoothness", Float) = 0.35
    }
    SubShader
    {
        Tags { "Queue"="Geometry" "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" }
        LOD 100

        Pass
        {
            Name "CityBuilding"
            Tags { "LightMode"="UniversalForward" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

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
                float3 posWS       : TEXCOORD0;
                float3 normalWS    : TEXCOORD1;
                float2 uv          : TEXCOORD2;
                float  fogFactor   : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseColor;
                float4 _BaseMap_ST;
                float4 _EmissionColor;
                float4 _SunDir;
                float _NightFactor;
                float _WindowScale;
                float _Smoothness;
            CBUFFER_END

            float hash21(float2 p)
            {
                p = frac(p * float2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return frac(p.x * p.y);
            }

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                UNITY_SETUP_INSTANCE_ID(IN);
                UNITY_TRANSFER_INSTANCE_ID(IN, OUT);
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionHCS = posInputs.positionCS;
                OUT.posWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.uv = TRANSFORM_TEX(IN.uv, _BaseMap);
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                float3 N = normalize(IN.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(IN.posWS));
                float3 L = normalize(_SunDir.xyz);

                float4 shadowCoord = TransformWorldToShadowCoord(IN.posWS);
                float rawShadow = MainLightRealtimeShadow(shadowCoord);
                float shadowFade = GetMainLightShadowFade(IN.posWS);
                float shadowAtten = lerp(rawShadow, 1.0, shadowFade);

                float3 texCol = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, IN.uv).rgb;
                float3 baseTint = _BaseColor.rgb * texCol;

                float sunAbove = smoothstep(-0.05, 0.15, L.y);
                float NdotL = saturate(dot(N, L)) * sunAbove * shadowAtten;
                float hemi = 0.5 + 0.5 * N.y;
                float groundAO = lerp(0.62, 1.0, smoothstep(0.0, 4.0, max(0.0, IN.posWS.y)));

                float3 ambientDay = lerp(float3(0.24, 0.25, 0.28), float3(0.55, 0.62, 0.72), hemi);
                float3 ambientNight = lerp(float3(0.06, 0.07, 0.11), float3(0.12, 0.15, 0.22), hemi);
                float3 ambient = lerp(ambientDay, ambientNight, saturate(_NightFactor));
                float3 sunLight = float3(1.0, 0.95, 0.88) * (NdotL * 0.92);

                float isRoof = step(0.55, abs(N.y));
                if (isRoof > 0.5)
                {
                    float grain = hash21(floor(IN.posWS.xz * 2.5));
                    float3 roofAlbedo = baseTint * lerp(0.76, 0.88, grain);
                    float edge = pow(1.0 - saturate(dot(N, V)), 3.0) * 0.08;
                    float3 col = roofAlbedo * (ambient + sunLight) * groundAO + edge + _EmissionColor.rgb;
                    col = MixFog(col, IN.fogFactor);
                    return half4(col, 1.0);
                }

                float horizCoord = abs(N.x) > abs(N.z) ? IN.posWS.z : IN.posWS.x;
                float2 winGrid = float2(horizCoord, IN.posWS.y) * max(0.2, _WindowScale) * 0.28;
                float2 cell = floor(winGrid);
                float2 f = frac(winGrid);

                float inWindowX = step(0.18, f.x) * step(f.x, 0.82);
                float inWindowY = step(0.22, f.y) * step(f.y, 0.84);
                float isWindow = inWindowX * inWindowY;

                float3 wallAlbedo = baseTint * 0.92;
                float3 glassAlbedo = lerp(float3(0.14, 0.20, 0.28), float3(0.32, 0.44, 0.58), hemi);
                float3 albedo = lerp(wallAlbedo, glassAlbedo, isWindow);

                float3 H = normalize(L + V);
                float fresnel = pow(1.0 - saturate(dot(N, V)), 3.0);
                float specPower = lerp(16.0, 64.0, isWindow * saturate(_Smoothness + 0.35));
                float spec = pow(saturate(dot(N, H)), specPower) * sunAbove * shadowAtten * lerp(0.06, 0.65, isWindow);
                float3 skyReflect = lerp(float3(0.35, 0.50, 0.72), float3(0.08, 0.12, 0.20), saturate(_NightFactor)) * fresnel * lerp(0.08, 0.45, isWindow);

                float cellRnd = hash21(cell + floor(IN.posWS.xz * 0.05));
                float litMask = step(0.45, cellRnd) * isWindow * saturate(_NightFactor);
                float3 warmGlow = lerp(float3(1.0, 0.78, 0.42), float3(0.95, 0.90, 0.82), hash21(cell * 1.7));
                float3 nightWindows = warmGlow * (litMask * 0.95);

                float3 finalCol = albedo * (ambient + sunLight) * groundAO + spec + skyReflect + nightWindows + _EmissionColor.rgb;
                finalCol = MixFog(finalCol, IN.fogFactor);
                return half4(finalCol, 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode"="ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma vertex ShadowPassVertex
            #pragma fragment ShadowPassFragment
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            Varyings ShadowPassVertex(Attributes input)
            {
                Varyings output;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_TRANSFER_INSTANCE_ID(input, output);
                float3 positionWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, _LightDirection));
                #if UNITY_REVERSED_Z
                    positionCS.z = min(positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #else
                    positionCS.z = max(positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                output.positionCS = positionCS;
                return output;
            }

            half4 ShadowPassFragment(Varyings input) : SV_TARGET
            {
                UNITY_SETUP_INSTANCE_ID(input);
                return 0;
            }
            ENDHLSL
        }
    }
}
