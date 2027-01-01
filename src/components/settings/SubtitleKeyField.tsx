import React, { useState } from 'react';
import { SUBTITLE_KEY_STORE } from '../../media/onlineSubtitles';

const read = () => { try { return localStorage.getItem(SUBTITLE_KEY_STORE) ?? ''; } catch { return ''; } };

export const SubtitleKeyField: React.FC = () => {
  const [value, setValue] = useState(read);
  return (
    <label className="block space-y-1">
      <span className="text-xs text-label-2">Online subtitles: OpenSubtitles.com API key (blank uses the app’s own)</span>
      <input
        value={value}
        spellCheck={false}
        autoComplete="off"
        data-nav-focusable="true"
        onChange={(e) => {
          setValue(e.target.value);
          try { localStorage.setItem(SUBTITLE_KEY_STORE, e.target.value.trim()); } catch { /* storage is optional */ }
        }}
        className="h-11 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
      />
    </label>
  );
};
