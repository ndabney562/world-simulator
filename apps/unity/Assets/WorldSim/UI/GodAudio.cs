using System;
using UnityEngine;
using WorldSim.Bridge;

namespace WorldSim.UI
{
    /// <summary>
    /// Procedural WebGL/desktop-safe audio cues for god powers and goal completions.
    /// Synthesizes short mono AudioClips once on enable and destroys them on disable.
    /// </summary>
    [RequireComponent(typeof(GameHud))]
    public sealed class GodAudio : MonoBehaviour
    {
        enum AmbienceMode { None, City, Storm, Space }
        const int SampleRate = 22050;
        GameHud hud;
        AudioSource source, ambientSource;
        AudioClip blessClip, inspireClip, dreadClip, curseClip, stormClip, gatherClip, goalClip;
        AudioClip cityAmbienceClip, stormAmbienceClip, spaceAmbienceClip;
        AmbienceMode currentAmbience;
        public bool Muted { get; set; }
        public int PlayedCount { get; private set; }
        public bool ClipsReady => blessClip != null && inspireClip != null && dreadClip != null
            && curseClip != null && stormClip != null && gatherClip != null && goalClip != null
            && cityAmbienceClip != null && stormAmbienceClip != null && spaceAmbienceClip != null;

        void OnEnable()
        {
            hud = GetComponent<GameHud>();
            source = GetComponent<AudioSource>();
            if (source == null) source = gameObject.AddComponent<AudioSource>();
            source.spatialBlend = 0f;
            source.playOnAwake = false;
            source.loop = false;
            source.volume = 0.35f;
            if (ambientSource == null)
            {
                ambientSource = gameObject.AddComponent<AudioSource>();
                ambientSource.spatialBlend = 0f;
                ambientSource.playOnAwake = false;
                ambientSource.loop = true;
                ambientSource.volume = 0.08f;
            }
            BuildClips();
            if (hud != null)
            {
                hud.Casted += OnCasted;
                hud.ConsequenceSeen += OnConsequence;
                hud.GoalCompleted += OnGoalCompleted;
            }
        }

        void OnDisable()
        {
            if (hud != null)
            {
                hud.Casted -= OnCasted;
                hud.ConsequenceSeen -= OnConsequence;
                hud.GoalCompleted -= OnGoalCompleted;
            }
            foreach (var c in new[] { blessClip, inspireClip, dreadClip, curseClip, stormClip, gatherClip, goalClip, cityAmbienceClip, stormAmbienceClip, spaceAmbienceClip })
            {
                if (c != null) DestroyImmediate(c);
            }
            blessClip = inspireClip = dreadClip = curseClip = stormClip = gatherClip = goalClip = null;
            cityAmbienceClip = stormAmbienceClip = spaceAmbienceClip = null;
            currentAmbience = AmbienceMode.None;
            if (ambientSource != null) { ambientSource.Stop(); ambientSource.clip = null; }
        }

        void BuildClips()
        {
            blessClip = Tone("GodBless", 0.35f, (t, d) =>
                (Mathf.Sin(2f * Mathf.PI * 523.25f * t)
                + 0.65f * Mathf.Sin(2f * Mathf.PI * 659.25f * t)
                + 0.45f * Mathf.Sin(2f * Mathf.PI * 783.99f * t)) * 0.35f * Envelope(t, d, 0.02f));
            inspireClip = Tone("GodInspire", 0.30f, (t, d) =>
            {
                float f = Mathf.Lerp(587.33f, 880f, t / d);
                return (Mathf.Sin(2f * Mathf.PI * f * t) + 0.35f * Mathf.Sin(4f * Mathf.PI * f * t)) * 0.4f * Envelope(t, d, 0.02f);
            });
            dreadClip = Tone("GodDread", 0.35f, (t, d) =>
                (Mathf.Sin(2f * Mathf.PI * 130.81f * t) + 0.8f * Mathf.Sin(2f * Mathf.PI * 138.59f * t)) * 0.4f * Envelope(t, d, 0.03f));
            curseClip = Tone("GodCurse", 0.30f, (t, d) =>
            {
                float f = Mathf.Lerp(260f, 155f, t / d);
                return (Mathf.Sin(2f * Mathf.PI * f * t) + 0.4f * Mathf.Sin(2f * Mathf.PI * (f * 1.41f) * t)) * 0.4f * Envelope(t, d, 0.015f);
            });
            stormClip = Tone("GodStorm", 0.60f, (t, d) =>
            {
                uint h = unchecked((uint)(t * SampleRate) * 747796405u + 2891336453u);
                float noise = ((h >> 16) / 65535f) * 2f - 1f;
                float rumble = Mathf.Sin(2f * Mathf.PI * 75f * t);
                return (0.55f * rumble + 0.35f * noise) * 0.45f * Envelope(t, d, 0.08f);
            });
            gatherClip = Tone("GodGather", 0.40f, (t, d) =>
                (Mathf.Sin(2f * Mathf.PI * 440f * t) + 0.4f * Mathf.Sin(2f * Mathf.PI * 880f * t)) * 0.4f * Envelope(t, d, 0.01f));
            goalClip = Tone("GodGoal", 0.45f, (t, d) =>
            {
                float f = t < 0.14f ? 523.25f : t < 0.28f ? 659.25f : 1046.5f;
                return (Mathf.Sin(2f * Mathf.PI * f * t) + 0.3f * Mathf.Sin(4f * Mathf.PI * f * t)) * 0.42f * Envelope(t, d, 0.015f);
            });
            cityAmbienceClip = Tone("CityAmbience", 2.0f, (t, d) =>
            {
                uint h = unchecked((uint)(t * SampleRate) * 747796405u + 2891336453u);
                float noise = ((h >> 16) / 65535f) * 2f - 1f;
                float hum = Mathf.Sin(2f * Mathf.PI * 58f * t) * 0.14f + Mathf.Sin(2f * Mathf.PI * 116f * t) * 0.06f;
                return (hum + noise * 0.08f) * LoopFade(t, d);
            });
            stormAmbienceClip = Tone("StormAmbience", 2.0f, (t, d) =>
            {
                uint h = unchecked((uint)(t * SampleRate) * 747796405u + 2891336453u);
                float noise = ((h >> 16) / 65535f) * 2f - 1f;
                float wind = Mathf.Sin(2f * Mathf.PI * 92f * t) * 0.18f;
                return (wind + noise * 0.28f) * LoopFade(t, d);
            });
            spaceAmbienceClip = Tone("SpaceAmbience", 2.0f, (t, d) =>
            {
                float drone = Mathf.Sin(2f * Mathf.PI * 110f * t) * 0.18f
                    + Mathf.Sin(2f * Mathf.PI * 165f * t) * 0.10f
                    + Mathf.Sin(2f * Mathf.PI * 220f * t) * 0.05f;
                return drone * LoopFade(t, d);
            });
        }

        static float LoopFade(float t, float d)
        {
            float fade = 0.05f;
            if (t < fade) return t / fade;
            if (t > d - fade) return Mathf.Max(0f, (d - t) / fade);
            return 1f;
        }

        public void UpdateAmbience(bool inSpace, bool stormActive)
        {
            if (ambientSource == null) return;
            if (!enabled || Muted)
            {
                if (ambientSource.isPlaying) ambientSource.Pause();
                return;
            }
            AmbienceMode target = inSpace ? AmbienceMode.Space : stormActive ? AmbienceMode.Storm : AmbienceMode.City;
            if (target != currentAmbience)
            {
                currentAmbience = target;
                ambientSource.clip = target == AmbienceMode.Space ? spaceAmbienceClip : target == AmbienceMode.Storm ? stormAmbienceClip : cityAmbienceClip;
                ambientSource.Play();
            }
            else if (!ambientSource.isPlaying && ambientSource.clip != null)
            {
                ambientSource.UnPause();
                if (!ambientSource.isPlaying) ambientSource.Play();
            }
        }

        static float Envelope(float t, float duration, float attack)
        {
            float a = attack > 0f ? Mathf.Clamp01(t / attack) : 1f;
            float r = Mathf.Clamp01(1f - t / duration);
            return a * r * r;
        }

        static AudioClip Tone(string name, float durationSeconds, Func<float, float, float> sampleAt)
        {
            int count = Mathf.Max(1, Mathf.RoundToInt(SampleRate * durationSeconds));
            var samples = new float[count];
            for (int i = 0; i < count; i++)
            {
                float t = i / (float)SampleRate;
                samples[i] = Mathf.Clamp(sampleAt(t, durationSeconds), -1f, 1f);
            }
            var clip = AudioClip.Create(name, count, 1, SampleRate, false);
            clip.SetData(samples, 0);
            return clip;
        }

        void Play(AudioClip clip, float volumeScale = 1f)
        {
            if (!enabled || Muted || source == null || clip == null) return;
            source.PlayOneShot(clip, volumeScale);
            PlayedCount++;
        }

        void OnCasted(ushort tag, ulong subject)
        {
            if (tag == HudCasts.WhisperTag) return;
            PlayPower(tag);
        }

        void OnConsequence(InspectionEvent e, SliceConsequences c)
        {
            if (e.Tag == HudCasts.WhisperTag) PlayPower(HudCasts.WhisperTag, e.C != 0);
            else if (c.RootTag == HudCasts.BlessTag && e.Tag == 15 && e.A != c.Subject) Play(blessClip, 0.5f);
        }

        void OnGoalCompleted(SliceGoal goal) => PlayGoalComplete();

        public void PlayPower(ushort tag, bool positive = true)
        {
            switch (tag)
            {
                case HudCasts.BlessTag: Play(blessClip); break;
                case HudCasts.CurseTag: Play(curseClip); break;
                case HudCasts.StormTag: Play(stormClip); break;
                case HudCasts.GatherTag: Play(gatherClip); break;
                case HudCasts.WhisperTag: Play(positive ? inspireClip : dreadClip); break;
            }
        }

        public void PlayGoalComplete() => Play(goalClip);
    }
}
