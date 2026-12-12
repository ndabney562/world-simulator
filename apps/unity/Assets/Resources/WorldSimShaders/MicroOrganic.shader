Shader "WorldSim/MicroOrganic"
{
    Properties
    {
        _CoreColor ("Core Color", Color) = (0.18, 0.04, 0.06, 1)
        _RimColor ("Rim Color", Color) = (0.98, 0.34, 0.38, 1)
        _RimPower ("Rim Power", Float) = 2.1
        _TimeSec ("Time", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" "Queue"="Geometry" }
        LOD 150

        Pass
        {
            Name "MicroOrganic"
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
                float4 _CoreColor;
                float4 _RimColor;
                float _RimPower;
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

                float ndotv = saturate(dot(N, V));
                float rim = pow(1.0 - ndotv, max(0.3, _RimPower));
                float wave = 0.5 + 0.5 * sin(IN.posWS.x * 0.6 + _TimeSec * 1.5) * cos(IN.posWS.z * 0.6 - _TimeSec * 1.2);
                float3 col = lerp(_CoreColor.rgb, _RimColor.rgb, saturate(rim * 0.92 + wave * 0.14));
                col += _RimColor.rgb * (rim * rim * 0.45);
                return half4(col, 1.0);
            }
            ENDHLSL
        }
    }
}
