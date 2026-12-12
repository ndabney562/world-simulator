Shader "WorldSim/VolumetricGlow"
{
    Properties
    {
        _Color ("Core Color", Color) = (1, 0.85, 0.5, 1)
        _RimColor ("Outer Color", Color) = (0.4, 0.6, 1, 1)
        _Power ("Falloff Power", Float) = 2.4
        _Intensity ("Intensity", Float) = 1.25
        _TimeSec ("Time", Float) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "RenderPipeline"="UniversalPipeline" "IgnoreProjector"="True" }
        LOD 100

        Pass
        {
            Name "VolumetricGlow"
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
                float4 _Color;
                float4 _RimColor;
                float _Power;
                float _Intensity;
                float _TimeSec;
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

                float core = pow(saturate(dot(N, V)), max(0.25, _Power));
                float shimmer = 0.90 + 0.10 * sin(_TimeSec * 2.2 + dot(IN.posWS, float3(0.3, 0.5, 0.7)));
                float3 col = lerp(_RimColor.rgb, _Color.rgb, core);
                return half4(col * core * _Intensity * shimmer, 1.0);
            }
            ENDHLSL
        }
    }
}
