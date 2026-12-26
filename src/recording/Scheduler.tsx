import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { channelTarget } from '../media/channels';
import { PlaybackEngine } from '../player/PlaybackEngine';
import { captureFromVideo } from './capture';
import { useRecording } from './RecordingContext';
import { getSchedules, removeSchedule, type Schedule } from './schedule';

/** Starts due recordings from a hidden, muted player. One at a time, and only while the app is open. */
export function Scheduler(): null {
  const { channels: filteredChannels } = useApp();
  const rec = useRecording();
  const latest = useRef({ filteredChannels, rec });
  latest.current = { filteredChannels, rec };

  useEffect(() => {
    let busy = false;
    let stopCurrent: (() => void) | null = null;

    const record = async (item: Schedule) => {
      const channel = latest.current.filteredChannels.find((c) => c.id === item.channelId);
      if (!channel || channel.locked) return;
      busy = true;
      const video = document.createElement('video');
      video.muted = true;
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.appendChild(video);
      const engine = new PlaybackEngine();
      let sessionId: string | null = null;
      const cleanup = () => {
        if (sessionId) void latest.current.rec.stopRecording(sessionId);
        engine.destroy();
        video.remove();
        removeSchedule(item.id);
        busy = false;
        stopCurrent = null;
      };
      stopCurrent = cleanup;
      engine.configure({ autoReconnect: true });
      engine.attachVideoElement(video);
      void engine.load(channelTarget(channel));
      window.setTimeout(cleanup, Math.max(0, item.end - Date.now()));
      // Wait for a picture, then start; give up after a minute.
      for (let i = 0; i < 60 && busy && video.readyState < 2; i++) await new Promise((r) => setTimeout(r, 1000));
      if (!busy) return;
      const result = await latest.current.rec.startRecording({
        title: item.title,
        sourceKind: 'channel',
        sourceId: channel.id,
        sourceLabel: channel.name,
        toDrive: false,
        capture: () => captureFromVideo(video),
      });
      if (result.ok === true) sessionId = result.sessionId;
      else {
        console.warn('Scheduled recording failed:', result.message);
        cleanup();
      }
    };

    const tick = () => {
      const now = Date.now();
      const due = getSchedules().find((s) => s.start <= now && s.end > now);
      if (due && !busy && latest.current.rec.ready) void record(due);
    };
    const timer = window.setInterval(tick, 10_000);
    return () => {
      window.clearInterval(timer);
      stopCurrent?.();
    };
  }, []);
  return null;
}
