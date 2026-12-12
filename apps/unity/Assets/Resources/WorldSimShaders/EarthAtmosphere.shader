Shader "WorldSim/EarthAtmosphere"
{
    Properties
    {
        _SunDir ("Sun Direction", Vector) = (0.65, 0.35, -0.68, 0)
        _Color ("Atmosphere Color", Color) = (0.28, 0.66, 1.0, 1.0)
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "RenderPipeline"="UniversalPipeline" "IgnoreProjector"="True" }
        LOD 100

        Pass
        {
            Name "AtmosphereLimb"
            Blend One One
            ZWrite Off
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float3 normalWS    : TEXCOORD0;
                float3 posWS       : TEXCOORD1;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            CBUFFER_START(UnityPerMaterial)
                float4 _SunDir;
                float4 _Color;
            CBUFFER_END

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                UNITY_SETUP_INSTANCE_ID(IN);
                UNITY_TRANSFER_INSTANCE_ID(IN, OUT);
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionHCS = posInputs.positionCS;
                OUT.posWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                float3 N = normalize(IN.normalWS);
                float3 V = normalize(GetWorldSpaceViewDir(IN.posWS));
                float3 L = normalize(_SunDir.xyz);

                float rim = pow(1.0 - saturate(dot(N, V)), 3.2);
                float sunFactor = saturate(dot(N, L) * 0.75 + 0.35);
                float terminator = exp(-pow((dot(N, L) + 0.04) * 5.0, 2.0));
                float3 limbCol = lerp(_Color.rgb, float3(0.98, 0.45, 0.20), terminator * 0.45);
                float3 col = limbCol * rim * sunFactor * 1.15;
                return half4(col, 1.0);
            }
            ENDHLSL
        }
    }
}
