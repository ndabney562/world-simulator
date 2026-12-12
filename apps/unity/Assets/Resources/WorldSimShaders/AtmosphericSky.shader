Shader "WorldSim/AtmosphericSky"
{
    Properties
    {
        _SunDir ("Sun Direction", Vector) = (0.4, 0.5, -0.7, 0)
        _SunColor ("Sun Color", Color) = (1.0, 0.94, 0.84, 1)
        _ZenithColor ("Zenith Color", Color) = (0.20, 0.42, 0.78, 1)
        _HorizonColor ("Horizon Color", Color) = (0.68, 0.80, 0.92, 1)
        _GroundColor ("Ground Color", Color) = (0.18, 0.19, 0.21, 1)
        _StarIntensity ("Star Intensity", Float) = 0
        _MieIntensity ("Mie Intensity", Float) = 0.45
    }
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" "RenderPipeline"="UniversalPipeline" }
        LOD 100

        Pass
        {
            Name "AtmosphericSky"
            Cull Off
            ZWrite Off

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float3 dirOS       : TEXCOORD0;
            };

            CBUFFER_START(UnityPerMaterial)
                float4 _SunDir;
                float4 _SunColor;
                float4 _ZenithColor;
                float4 _HorizonColor;
                float4 _GroundColor;
                float _StarIntensity;
                float _MieIntensity;
            CBUFFER_END

            float hash31(float3 p)
            {
                p = frac(p * float3(443.8975, 397.2973, 491.1871));
                p += dot(p, p.yxz + 19.19);
                return frac((p.x + p.y) * p.z);
            }

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                OUT.dirOS = IN.positionOS.xyz;
                OUT.positionHCS = TransformObjectToHClip(IN.positionOS.xyz);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float3 dir = normalize(IN.dirOS);
                float3 sunDir = normalize(_SunDir.xyz);

                float upFactor = pow(saturate(dir.y), 0.55);
                float3 sky = lerp(_HorizonColor.rgb, _ZenithColor.rgb, upFactor);

                float horizonBand = pow(1.0 - saturate(abs(dir.y)), 6.0);
                float sunAbove = smoothstep(-0.08, 0.12, sunDir.y);
                sky += _SunColor.rgb * (horizonBand * 0.18 * sunAbove);

                float groundBlend = smoothstep(0.0, -0.18, dir.y);
                sky = lerp(sky, _GroundColor.rgb, groundBlend);

                float sunDot = saturate(dot(dir, sunDir));
                float mieHalo = pow(sunDot, 10.0) * _MieIntensity * 0.55 + pow(sunDot, 64.0) * _MieIntensity * 0.75;
                float sunDisc = smoothstep(0.9988, 0.9996, sunDot) * 2.2;
                sky += _SunColor.rgb * (mieHalo + sunDisc) * sunAbove;

                if (dir.y > 0.05 && _StarIntensity > 0.001)
                {
                    float3 starCell = floor(dir * 165.0);
                    float rnd = hash31(starCell);
                    float starMask = step(0.992, rnd) * smoothstep(0.05, 0.35, dir.y);
                    float brightness = (rnd - 0.992) / 0.008;
                    sky += float3(0.85, 0.92, 1.0) * (starMask * brightness * _StarIntensity * 1.15);
                }

                return half4(sky, 1.0);
            }
            ENDHLSL
        }
    }
}
