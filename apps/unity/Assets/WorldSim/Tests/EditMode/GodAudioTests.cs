using System.Collections;
using NUnit.Framework;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using WorldSim.Rendering;
using WorldSim.UI;

namespace WorldSim.Tests.EditMode
{
    public sealed class GodAudioTests
    {
        [UnityTest]
        public IEnumerator SynthesizesAllClipsTracksPlayedCountAndRespectsMute()
        {
            yield return new EnterPlayMode();
            var go = new GameObject("GodAudio test");
            try
            {
                go.AddComponent<SliceDemo>();
                go.AddComponent<GameHud>();
                yield return null;
                var audio = go.GetComponent<GodAudio>();
                Assert.That(audio, Is.Not.Null);
                Assert.That(audio.ClipsReady, Is.True);
                Assert.That(audio.PlayedCount, Is.Zero);
                audio.PlayPower(HudCasts.BlessTag);
                audio.PlayPower(HudCasts.WhisperTag, true);
                audio.PlayPower(HudCasts.WhisperTag, false);
                audio.PlayPower(HudCasts.CurseTag);
                audio.PlayPower(HudCasts.StormTag);
                audio.PlayPower(HudCasts.GatherTag);
                audio.PlayGoalComplete();
                Assert.That(audio.PlayedCount, Is.EqualTo(7));
                audio.Muted = true;
                audio.PlayPower(HudCasts.BlessTag);
                audio.PlayGoalComplete();
                Assert.That(audio.PlayedCount, Is.EqualTo(7), "Muted playback must not fire cues.");
                audio.UpdateAmbience(false, false);
                audio.Muted = false;
                audio.UpdateAmbience(false, false);
                audio.UpdateAmbience(false, true);
                audio.UpdateAmbience(true, false);
            }
            finally
            {
                Object.DestroyImmediate(go);
            }
            yield return new ExitPlayMode();
        }

        [UnityTest]
        public IEnumerator HudMuteToggleAndCastTriggerAudioInRealBlock()
        {
            yield return new EnterPlayMode();
            var loading = EditorSceneManager.LoadSceneAsyncInPlayMode("Assets/WorldSim/Scenes/RealBlock.unity", new LoadSceneParameters(LoadSceneMode.Single));
            while (!loading.isDone) yield return null;
            var hud = Object.FindFirstObjectByType<GameHud>();
            var audio = Object.FindFirstObjectByType<GodAudio>();
            Assert.That(hud, Is.Not.Null);
            Assert.That(audio, Is.Not.Null);
            for (int i = 0; i < 3; i++) yield return null;
            Assert.That(hud.IsMuted, Is.False);
            hud.ToggleMute();
            Assert.That(hud.IsMuted, Is.True);
            hud.ToggleMute();
            Assert.That(hud.IsMuted, Is.False);
            int before = audio.PlayedCount;
            hud.CastStorm();
            Assert.That(audio.PlayedCount, Is.GreaterThan(before));
            yield return new ExitPlayMode();
        }
    }
}
