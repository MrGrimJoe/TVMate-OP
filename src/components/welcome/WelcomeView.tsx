import { Camera, ChevronRight, FileText, KeyRound } from 'lucide-react';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { firstUrlIn, setLinkDraft, setSourceDraft } from '../../nav/drafts';

/** The first screen of a new install: one box for a link, and the three things that are not a link. */
export const WelcomeView: React.FC = () => {
  const { setSection } = useApp();
  const [link, setLink] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setLinkDraft(firstUrlIn(link));
    setSection('add');
  };

  const choices = [
    { icon: KeyRound, title: 'Sign in to a provider', text: 'Xtream or Stalker account from your IPTV service', go: () => { setSourceDraft('xtream'); setSection('sources'); } },
    { icon: FileText, title: 'Open a playlist file', text: 'An M3U file saved on this device', go: () => { setSourceDraft('m3u'); setSection('sources'); } },
    { icon: Camera, title: 'Set up a camera', text: 'A phone or network camera on your Wi-Fi', go: () => setSection('camera-setup') },
  ];

  return (
    <div className="mx-auto w-full max-w-xl px-5 py-10 sm:py-20">
      <h1 className="text-3xl font-bold tracking-tight text-label sm:text-4xl">What do you want to watch?</h1>
      <p className="mt-3 text-sm leading-relaxed text-label-2">
        Paste your link. TVmate then shows only the pages that link has something for.
      </p>

      <form onSubmit={submit} className="mt-6 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="welcome-link" className="sr-only">Your link</label>
        <input
          id="welcome-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Playlist, provider or stream address"
          autoComplete="off"
          spellCheck={false}
          className="min-h-[52px] w-full rounded-lg border border-white/15 bg-surface px-4 text-base text-label placeholder:text-label-3 focus:border-accent-text"
        />
        <button type="submit" disabled={!link.trim()} className="min-h-[52px] shrink-0 rounded-lg bg-accent px-6 text-sm font-semibold text-white hover:bg-accent-pressed disabled:opacity-50">
          Continue
        </button>
      </form>

      <ul className="mt-10 divide-y divide-white/[0.08] border-y border-white/[0.08]">
        {choices.map(({ icon: Icon, title, text, go }) => (
          <li key={title}>
            <button type="button" data-nav-focusable="true" onClick={go} className="flex min-h-[64px] w-full items-center gap-4 px-1 py-3 text-left hover:bg-white/[0.03]">
              <Icon className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-label">{title}</span>
                <span className="block text-xs text-label-2">{text}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-label-3" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
